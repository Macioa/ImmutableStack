#!/usr/bin/env node
/**
 * Makes a sample project with the immutable commands, runs it, and checks it in a browser.
 * Results go to test/output: report.html, screenshots and logs. Nothing outside test/ changes.
 * Needs Node 22 or newer, git and an internet connection; the bundle brings Elixir and Erlang.
 *
 * Usage: node test/run.mjs [--reuse]
 * --reuse checks the sample made by the last run instead of making a new one; the report then
 * shows that run's command times and its check without auth.
 *
 * @module test/run
 * @example
 * ```sh
 * node test/run.mjs
 * ```
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { HOME_DIR, LOGS_DIR, SHOTS_DIR, TEST_DIR, WORK_DIR } from "./lib/paths.mjs";

const REUSE = process.argv.includes("--reuse");
const SAVED_FILE = join(WORK_DIR, "last_run.json");
const FIRST_PORT = 4700;

const say = (text) => process.stdout.write(`${text}\n`);

/** The only step before the imports below can load; npm is a batch file on Windows */
const installPackages = () => {
  if (existsSync(join(TEST_DIR, "node_modules", "playwright"))) return;
  say("Installing the test's packages");
  const { status } = spawnSync("npm install --no-fund --no-audit", {
    cwd: TEST_DIR,
    shell: true,
    stdio: "inherit",
  });
  if (status !== 0) throw new Error("npm install failed in test/");
};

const isFree = (port) =>
  new Promise((resolve) => {
    const server = createServer();
    server.once("error", () => resolve(false));
    server.listen(port, () => server.close(() => resolve(true)));
  });

const freePort = async (port) => ((await isFree(port)) ? port : freePort(port + 1));

const findPorts = async () => {
  const web = await freePort(FIRST_PORT),
    auth = await freePort(web + 1),
    oauth = await freePort(auth + 1);
  return { web, auth, oauth };
};

const cleanOutput = () => {
  if (!REUSE) [LOGS_DIR, SHOTS_DIR].forEach((dir) => rmSync(dir, { recursive: true, force: true }));
  [SHOTS_DIR, LOGS_DIR, HOME_DIR].forEach((dir) => mkdirSync(dir, { recursive: true }));
};

/** Runs a setup step, keeping its time and note (or error) for the report */
const timedStep = (setup) => async (name, action) => {
  const began = Date.now(),
    record = (details) => setup.push({ name, seconds: (Date.now() - began) / 1000, ...details });
  say(`- ${name}`);
  try {
    const result = await action();
    record({ note: typeof result === "string" ? result : "" });
    return result;
  } catch (error) {
    record({ error: error.message.split("\n")[0] });
    throw error;
  }
};

const loadModules = async () => {
  const names = ["bundle", "tool", "commands", "project", "oauth", "browser", "checks", "report"],
    loaded = await Promise.all(names.map((name) => import(`./lib/${name}.mjs`)));
  return Object.fromEntries(names.map((name, index) => [name, loaded[index]]));
};

/** Starts the app, runs a stage's checks in the browser and stops the app again */
const checkStage = async (stage, { modules, step, checks, ports, env }) => {
  const { project, browser, checks: suite } = modules,
    { uiUrl, stopApp } = await step("Start the app", () => project.startApp(env)),
    { newPage, close } = await browser.openBrowser(uiUrl).catch((error) => {
      stopApp();
      throw error;
    }),
    onCheck = (result) => {
      checks.push(result);
      say(`    ${result.passed ? "pass" : "FAIL"}  ${result.name}`);
    };
  return suite
    .runChecks(stage, {
      newPage,
      api: `http://localhost:${ports.web}`,
      auth: `http://localhost:${ports.auth}`,
      onCheck,
    })
    .finally(() => Promise.all([close(), stopApp()]));
};

const runCommands = (stage, name, { modules, step, commands }) =>
  step(name, () =>
    modules.commands.runStage(stage, {
      onStep: (result) => {
        commands.push(result);
        say(`    ${result.seconds.toFixed(1)} s  ${result.command}`);
      },
    }),
  );

/** First stage: the project has no sign-in yet, so the entity without auth is open to anyone */
const makeSample = async (context) => {
  const { modules, step, commands, checks, ports } = context,
    { bundle, tool, project } = modules,
    env = { PORT: ports.web };
  await step("Download the dependency bundle", bundle.pullBundle);
  await step("Put its dependencies in the cache", bundle.injectCache);
  await step("Build the immutable commands", tool.buildTool);
  await runCommands("public", "Make the project and the entity without auth", context);
  project.preparePublicPage();
  await step("Compile and migrate", () => project.setupDatabase(env, { seed: false }));
  await checkStage("public", { ...context, env });
  await modules.commands.discardEdits();
  await runCommands("auth", "Add auth, queues, workers and the other entities", context);
  writeFileSync(SAVED_FILE, JSON.stringify({ commands, checks }));
};

/** Second stage: accounts, OAuth, access and queues */
const checkSample = async (context) => {
  const { modules, step, ports } = context,
    { commands, project, oauth } = modules,
    env = { PORT: ports.web, AUTH_PORT: ports.auth, ...oauth.oauthKeys() },
    providers = await oauth.startOAuth(ports.oauth);
  await commands.discardEdits();
  project.prepareProject({ oauthPort: ports.oauth });
  await step("Compile, migrate and seed", () => project.setupDatabase(env));
  return checkStage("auth", { ...context, env }).finally(providers.close);
};

const runAll = async (context) => {
  await context.step("Install the test browser", context.modules.browser.installBrowser);
  if (!REUSE) await makeSample(context);
  await checkSample(context);
  return true;
};

const main = async () => {
  cleanOutput();
  installPackages();
  const setup = [],
    { commands, checks } = REUSE
      ? JSON.parse(readFileSync(SAVED_FILE, "utf8"))
      : { commands: [], checks: [] },
    modules = await loadModules(),
    context = { modules, commands, checks, step: timedStep(setup), ports: await findPorts() },
    finished = await runAll(context).catch((error) => say(`\nStopped: ${error.message}`)),
    { file, passed, count } = modules.report.writeReport({
      setup,
      commands,
      checks,
      expected: modules.checks.CHECKS,
    });
  writeFileSync(join(LOGS_DIR, "checks.json"), JSON.stringify(checks, null, 2));
  say(`\n${passed} of ${count} checks passed\nReport: ${file}`);
  process.exit(finished && passed === count ? 0 : 1);
};

main();
