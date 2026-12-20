/**
 * Live keys from Infisical cloud, read only. The sample pulls them itself while it compiles
 * (mix infisical.pull), with the login the Infisical CLI already has on this computer.
 *
 * Only key names are kept here: values go from Infisical to the sample and nowhere else. The
 * sample's copy of the login is deleted when the run ends, and so are its compiled keys.
 *
 * @module test/lib/local/infisical
 * @example
 * ```js
 * import { connectInfisical } from "./infisical.mjs";
 * const { projectId, names, stop } = connectInfisical();
 * ```
 */
import { spawnSync } from "node:child_process";
import { existsSync, globSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isWindows } from "../exec.mjs";
import { APP, HOME_DIR, PROJECT_DIR } from "../paths.mjs";

/** The project that holds the test keys */
const PROJECT = process.env.E2E_INFISICAL_PROJECT || "infpid";
const ENVIRONMENT = "dev";

const SESSION_FILE = join(HOME_DIR, `.${APP}`, "infisical_session");

const LOGIN_HINT = "Log in with: infisical login";

/** npm's Windows launcher is a batch file around the real program */
const program = () => {
  const real = join(process.env.APPDATA || "", "npm/node_modules/@infisical/cli/bin/infisical.exe");
  return isWindows && existsSync(real) ? real : "infisical";
};

const infisical = (args) => {
  const { status, stdout } = spawnSync(program(), [...args, "--silent", "--telemetry=false"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    timeout: 60_000,
  });
  if (status !== 0) throw new Error(`Infisical did not answer. ${LOGIN_HINT}`);
  return stdout;
};

/** Names of the filled-in keys; the values are dropped as soon as they are parsed */
const keyNames = (projectId) => {
  const secrets = JSON.parse(
    infisical([
      ...["secrets", "--projectId", projectId, "--env", ENVIRONMENT],
      ...["--recursive", "-o", "json"],
    ]),
  );
  return (secrets || [])
    .filter(({ secretValue }) => secretValue)
    .map(({ secretKey }) => secretKey)
    .sort();
};

const saveSession = () => {
  const token = infisical(["user", "get", "token", "--plain"]).trim();
  if (token.split(".").length !== 3) throw new Error(`No Infisical login. ${LOGIN_HINT}`);
  mkdirSync(join(SESSION_FILE, ".."), { recursive: true });
  writeFileSync(SESSION_FILE, token, { mode: 0o600 });
};

/** The app that holds the compiled keys; without it the next run compiles that app again */
const COMPILED_APP = `_build/*/lib/${APP}`;

const disconnect = () => {
  rmSync(SESSION_FILE, { force: true });
  globSync(COMPILED_APP, { cwd: PROJECT_DIR }).forEach((dir) =>
    rmSync(join(PROJECT_DIR, dir), { recursive: true, force: true }),
  );
};

/** Giving the sample the project's id also stops it from creating a project of its own */
const findProject = () => {
  const projects = JSON.parse(infisical(["secrets-manager", "projects", "get", "-o", "json"])),
    { id } = projects.find(({ name }) => name === PROJECT) || {};
  if (!id) throw new Error(`No Infisical project named ${PROJECT}`);
  return id;
};

const connectInfisical = () => {
  const projectId = findProject(),
    names = keyNames(projectId);
  saveSession();
  return { projectId, names, stop: disconnect };
};

export { connectInfisical };
