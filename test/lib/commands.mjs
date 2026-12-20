/**
 * The immutable commands the sample is made with, in order, each timed and committed on its own.
 *
 * They run in two stages. Once add_auth has run every route needs a signed-in user, so the entity
 * without auth is made first, and the run can check it signed out before the second stage.
 *
 * @module test/lib/commands
 * @example
 * ```js
 * import { runStage } from "./commands.mjs";
 * const timings = await runStage("public", { onStep: console.log });
 * await runCommands([{ command: "add_queue", args: ["jobs"] }]);
 * ```
 */
import { mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { ENTITIES, fillGenfile } from "./entities.mjs";
import { run } from "./exec.mjs";
import { APP, PROJECT_DIR, WORK_DIR } from "./paths.mjs";
import { immutable } from "./tool.mjs";

const entityCommands = (entity) => [
  {
    command: "genfile",
    args: [entity.name, "-quick"],
    after: () => fillGenfile(PROJECT_DIR, entity),
  },
  { command: "gen", args: [`.genfile_${entity.name}.ts`, "-quick"] },
];

const [PUBLIC_ENTITY, ...AUTH_ENTITIES] = ENTITIES;

const PUBLIC_COMMANDS = [
  { command: "init", args: [APP, "-sqlite", "-cache", "-quick"], cwd: WORK_DIR },
  ...entityCommands(PUBLIC_ENTITY),
];

const AUTH_COMMANDS = [
  { command: "add_auth", args: ["-quick"] },
  { command: "add_queue", args: ["jobs", "-quick"] },
  { command: "add_worker", args: ["announce", "-queue", "jobs", "-quick"] },
  { command: "add_queue", args: ["news", "-pubsub", "-quick"] },
  { command: "add_worker", args: ["publish_news", "-queue", "news", "-quick"] },
  ...AUTH_ENTITIES.flatMap(entityCommands),
];

const STAGES = { public: PUBLIC_COMMANDS, auth: AUTH_COMMANDS };

const COMMANDS = [...PUBLIC_COMMANDS, ...AUTH_COMMANDS];

const label = ({ command, args }) => `immutable -${command} ${args.join(" ")}`;

const git = (args) =>
  run("git", ["-c", "user.name=e2e", "-c", "user.email=e2e@localhost", ...args], {
    cwd: PROJECT_DIR,
    log: "git",
    shell: false,
  });

const commit = async (message) => {
  await git(["add", "-A"]);
  return git(["commit", "--quiet", "--allow-empty", "-m", message]);
};

const INIT_DEPENDENCIES = /\[time\] deps \(mix \+ pnpm\)\s+([\d.]+)s/;

/** The part of a command's time that init spent on dependencies, from its own [time] line */
const dependencySeconds = (file) =>
  Number(readFileSync(file, "utf8").match(INIT_DEPENDENCIES)?.[1] || 0);

/** Migrations are numbered by the second, so two commands in one second could share a number */
const NEXT_SECOND = 1000;

const runCommand = async (step, number) => {
  const { command, args, cwd = PROJECT_DIR, after = () => null } = step,
    log = `${String(number).padStart(2, "0")}_${command}`,
    { seconds, file } = await immutable(command, args, { cwd, log });
  after();
  if (command === "init") await git(["init", "--quiet"]);
  await Promise.all([commit(label(step)), sleep(NEXT_SECOND)]);
  return { command: label(step), seconds, dependencies: dependencySeconds(file) };
};

/** A new home has no saved git domain, and init would stop to ask for one */
const skipGitDomainQuestion = () =>
  immutable("settings", ["-settings", "gitDom:", "false"], { cwd: WORK_DIR, log: "00_settings" });

/** Emptied, not removed: Windows keeps a folder while any program was started from it */
const startOver = () => {
  mkdirSync(PROJECT_DIR, { recursive: true });
  readdirSync(PROJECT_DIR).forEach((name) =>
    rmSync(join(PROJECT_DIR, name), { recursive: true, force: true, maxRetries: 5 }),
  );
  return skipGitDomainQuestion();
};

/** Back to what the commands wrote, without the test's own edits */
const discardEdits = async () => {
  await git(["checkout", "--quiet", "."]);
  return git(["clean", "-fdq"]);
};

/** Runs commands in order, numbering their logs from first; stops at the first that fails */
const runCommands = (steps, { onStep = () => null, first = 1 } = {}) =>
  steps.reduce(async (earlier, step, index) => {
    const done = await earlier,
      result = await runCommand(step, first + index);
    onStep(result);
    return [...done, result];
  }, Promise.resolve([]));

const runStage = async (stage, { onStep } = {}) => {
  const steps = STAGES[stage];
  if (stage === "public") await startOver();
  return runCommands(steps, { onStep, first: COMMANDS.indexOf(steps[0]) + 1 });
};

export { runStage, runCommands, startOver, discardEdits, commit, entityCommands };
