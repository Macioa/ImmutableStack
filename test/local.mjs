#!/usr/bin/env node
/**
 * The second suite: checks what the first one (run.mjs) can't, on this computer. Live keys from
 * Infisical cloud, Postgres, TimescaleDB, Kafka, a cluster, mobile, Docker and Terraform files.
 * Results go to test/output/local. A whole run of committed code is also saved in
 * test/results/local: push that to finish a pull request's "Local suite" check. Nothing outside test/ changes, and Infisical is only read.
 *
 * Needs Node 22 or newer, git, Postgres with pgvector, and the Infisical CLI logged in. Docker and
 * Terraform are optional: a check without its key or tool is a warning, not a failure.
 *
 * Usage: node test/local.mjs [--reuse] [--only text]
 * --reuse checks the sample made by the last run instead of making a new one.
 * --only runs just the checks whose area or name matches the text, such as "cluster|kafka".
 *
 * @module test/local
 * @example
 * ```sh
 * node test/local.mjs
 * ```
 */
import "./lib/local/suite.mjs";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Loaded after suite.mjs has named the suite, which decides the folders they use */
const { LOGS_DIR, WORK_DIR } = await import("./lib/paths.mjs");
const { codeVersion, isCommitted } = await import("./lib/code.mjs");
const { cleanOutput, installPackages, isFree, say, sayCheck, sayCommand, timedStep } =
  await import("./lib/setup.mjs");

const REUSE = process.argv.includes("--reuse");
const [, ONLY = ""] = process.argv.join("\n").split("--only\n");
const SAVED_FILE = join(WORK_DIR, "last_run.json");

const NOT_TESTED = {
  why: "These need a person, a phone or a paid account.",
  items: [
    [
      "Signing in at a provider",
      "providers block automated sign-ins; the keys are checked instead",
    ],
    ["Payment webhooks", "the provider has to reach this computer"],
    ["Real email", "email goes to Mailpit, the local inbox"],
    ["Android and iOS builds", "need an emulator or a phone; the web build is checked"],
    ["Deploying to a cloud", "the Terraform files are checked, not applied"],
  ],
};

const SHARED = [
  "bundle",
  "tool",
  "commands",
  "project",
  "browser",
  "report",
  "results",
  "run_checks",
];
const LOCAL = ["commands", "services", "infisical", "project", "scripts"];
const CHECKS = ["checks_live", "checks_app", "checks_docker"];

const loadAll = async (names, dir) => {
  const loaded = await Promise.all(names.map((name) => import(`./lib/${dir}${name}.mjs`)));
  return Object.fromEntries(names.map((name, index) => [name, loaded[index]]));
};

const loadModules = async () => {
  const shared = await loadAll(SHARED, ""),
    local = await loadAll(LOCAL, "local/"),
    { checks_live, checks_app, checks_docker } = await loadAll(CHECKS, "local/"),
    appChecks = [...checks_live.LIVE_CHECKS, ...checks_app.APP_CHECKS],
    dockerChecks = checks_docker.DOCKER_CHECKS;
  return { ...shared, local, appChecks, dockerChecks, all: [...appChecks, ...dockerChecks] };
};

const wanted = ({ area, name }) => new RegExp(ONLY, "i").test(`${area} ${name}`);

/** Sign-in providers only accept the addresses registered with them, which hold these ports */
const portsAreFree = async (ports) => {
  const free = await Promise.all(ports.map(isFree)),
    taken = ports.filter((_port, index) => !free[index]);
  if (taken.length) throw new Error(`Close what uses port ${taken.join(", ")}, then run again`);
};

const makeSample = async ({ modules, step, commands, code }) => {
  const { bundle, tool, commands: shared, local } = modules;
  await step("Download the dependency bundle", bundle.pullBundle);
  await step("Put its dependencies in the cache", () =>
    bundle.injectCache({ database: "postgres" }),
  );
  await step("Build the immutable commands", tool.buildTool);
  await shared.startOver();
  await step("Make the project", () =>
    shared.runCommands(local.commands.LOCAL_COMMANDS, {
      onStep: (result) => {
        commands.push(result);
        sayCommand(result);
      },
    }),
  );
  writeFileSync(SAVED_FILE, JSON.stringify({ commands, code }));
};

/** What a step started is stopped when the run ends, whatever happens in between */
const startService = async ({ step, cleanups }, name, action) => {
  const { stop, ...service } = await step(name, async () => action());
  cleanups.push(stop);
  return service;
};

const startServices = async (context) => {
  const { infisical, services } = context.modules.local,
    keys = await startService(context, "Read key names from Infisical", infisical.connectInfisical),
    postgres = await startService(context, "Start Postgres", services.startPostgres),
    containers = await startService(
      context,
      "Start Kafka and TimescaleDB",
      services.startContainers,
    );
  return { ...keys, ...postgres, ...containers };
};

const runChecks = (picked, { modules, checks }, context) =>
  modules.run_checks.runCheckList(modules.all, picked.filter(wanted), {
    ...context,
    onCheck: (result) => {
      checks.push(result);
      sayCheck(result);
    },
  });

const prepareApp = async ({ modules, step }, env) => {
  const { local, commands, project } = modules;
  await commands.discardEdits();
  local.project.prepareLocal();
  await step("Pull the live keys from Infisical", () => local.project.pullKeys(env));
  await step("Compile, migrate and seed", () => project.setupDatabase(env));
  return step("Ask the providers about the keys", () => local.scripts.runScript("keys", env));
};

const checkApp = async (context, services) => {
  const { modules, step, cleanups } = context,
    { PORTS, localEnv, startFirstNode } = modules.local.project,
    env = localEnv(services),
    at = (port) => `http://localhost:${port}`,
    keyAnswers = await prepareApp(context, env),
    { uiUrl, storeUrl, stopApp } = await step("Start the app", () => startFirstNode(env)),
    _stopLater = cleanups.push(stopApp),
    { newPage, close } = await modules.browser.openBrowser(uiUrl);
  await runChecks(modules.appChecks, context, {
    ...services,
    newPage,
    uiUrl,
    env,
    keyAnswers,
    storeUrl,
    api: at(PORTS.web),
    auth: at(PORTS.auth),
    billing: at(PORTS.billing),
    partner: at(PORTS.partner),
    mailpit: at(PORTS.inbox),
  }).finally(() => Promise.all([close(), stopApp()]));
};

const checkDocker = async (context, services) => {
  const { newPage, close } = await context.modules.browser.openBrowser("about:blank");
  await runChecks(context.modules.dockerChecks, context, { newPage, ...services }).finally(close);
};

const checkSample = async (context, services) => {
  const { appChecks, dockerChecks } = context.modules;
  if (appChecks.some(wanted)) await checkApp(context, services);
  if (dockerChecks.some(wanted)) await checkDocker(context, services);
  return true;
};

const runAll = async (context) => {
  const { modules, step, cleanups } = context,
    { project } = modules.local;
  await portsAreFree(Object.values(project.PORTS));
  await step("Install the test browser", modules.browser.installBrowser);
  if (!REUSE) await makeSample(context);
  cleanups.push(project.stopEpmd);
  return checkSample(context, await startServices(context));
};

const cleanUp = (cleanups) =>
  cleanups.reduceRight((earlier, cleanup) => earlier.then(cleanup), Promise.resolve());

/** Only a whole run of committed code is worth saving: GitHub matches results to the code */
const saveForGitHub = ({ modules, code, sampleCode }) => {
  switch (true) {
    case !!ONLY:
      return say("Not saved for GitHub: --only leaves checks out");
    case !code:
      return say("Not saved for GitHub: commit your changes, then run again");
    case code !== sampleCode:
      return say("Not saved for GitHub: the sample is of older code, run without --reuse");
    default:
      modules.results.saveLocalResults();
      return say("Saved for GitHub: commit test/results and push");
  }
};

const finish = (context, finished) => {
  const { modules, setup, commands, checks, code } = context,
    { file, passed, warnings, count } = modules.report.writeReport({
      setup,
      commands,
      checks,
      expected: modules.all.filter(wanted),
      title: "Immutable Stack local test report",
      notTested: NOT_TESTED,
      finished: !!finished,
      code,
    });
  writeFileSync(join(LOGS_DIR, "checks.json"), JSON.stringify(checks, null, 2));
  say(`\n${passed} of ${count - warnings} checks passed, ${warnings} warnings (no key or tool)`);
  say(`Report: ${file}`);
  if (finished) saveForGitHub(context);
  process.exit(finished && passed + warnings === count ? 0 : 1);
};

const main = async () => {
  const _folders = cleanOutput({ keep: REUSE }),
    _packages = installPackages(),
    setup = [],
    cleanups = [],
    code = isCommitted() ? codeVersion() : null,
    { commands, code: sampleCode } = REUSE
      ? JSON.parse(readFileSync(SAVED_FILE, "utf8"))
      : { commands: [], code },
    modules = await loadModules(),
    context = {
      ...{ modules, setup, commands, cleanups, code, sampleCode },
      checks: [],
      step: timedStep(setup),
    },
    _interrupt = process.once("SIGINT", () => cleanUp(cleanups).finally(() => process.exit(1))),
    finished = await runAll(context).catch((error) => say(`\nStopped: ${error.message}`));
  await cleanUp(cleanups);
  finish(context, finished);
};

main();
