/**
 * Checks of what is generated for deploying: the single-server compose file, a release image, the
 * Terraform files, and a release deployed to each cloud's emulator. No real cloud is used.
 *
 * Everything gets the imm_e2e name and free ports, and is removed after its check.
 *
 * @module test/lib/local/checks_docker
 * @example
 * ```js
 * import { DOCKER_CHECKS } from "./checks_docker.mjs";
 * ```
 */
import { spawnSync } from "node:child_process";
import { globSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { run } from "../exec.mjs";
import { PROJECT_DIR, WORK_DIR } from "../paths.mjs";
import { freePort } from "../setup.mjs";
import { needsDocker } from "./checks_app.mjs";
import { cloudCheck } from "./checks_cloud.mjs";
import { CLOUDS } from "./commands.mjs";
import { evidence } from "./evidence.mjs";
import { docker } from "./services.mjs";

const NAME = "imm_e2e";
const RELEASE_DIR = join(PROJECT_DIR, "docker", "build", "live");
const OVERRIDE = join(WORK_DIR, "compose.override.yaml");
/** A first build downloads and compiles everything inside the image */
const BUILD_TIME = 40 * 60_000;

/** Only the web port is opened, so nothing already running here is in the way */
const overrideFile = (port) => `services:
  sample_server:
    ports: !override
      - "127.0.0.1:${port}:4000"
  sample_db:
    ports: !reset []
`;

const notBuilt = (log) => () => {
  throw new Error(`The image did not build or start: see logs/${log}.log`);
};

const compose = (args, options) =>
  docker(
    [
      ...["compose", "-p", NAME, "--env-file", join(PROJECT_DIR, "docker", ".env")],
      ...["-f", join(PROJECT_DIR, "docker", "compose.yaml"), "-f", OVERRIDE, ...args],
    ],
    { cwd: PROJECT_DIR, env: { COMPOSE_PROFILES: "" }, ...options },
  );

const answersAt = async (url, tries = 120) => {
  const response = await fetch(url).catch(() => null);
  if (response?.ok) return response.json();
  if (!tries) throw new Error(`${url} did not answer`);
  await sleep(1000);
  return answersAt(url, tries - 1);
};

const composeCheck = {
  area: "Deploying",
  name: "Docker compose: the single server builds and starts",
  blank: true,
  needs: needsDocker,
  run: async ({ page }) => {
    const port = await freePort(4800);
    writeFileSync(OVERRIDE, overrideFile(port));
    try {
      await compose(["up", "-d", "--build"], { log: "docker_compose", timeout: BUILD_TIME }).catch(
        notBuilt("docker_compose"),
      );
      const { current_node } = await answersAt(`http://localhost:${port}/nodes`);
      await evidence(page, "Docker compose, single server", [
        ["Containers", "app, Postgres"],
        ["The app answers as", current_node],
      ]);
    } finally {
      await compose(["logs", "--no-color"], { log: "docker_compose_logs" }).catch(() => null);
      await compose(["down", "-v", "--rmi", "local"], { log: "docker_compose_down" });
    }
  },
};

const IMAGE = `${NAME}_web`;

const imageSize = () => {
  const { stdout } = spawnSync("docker", ["image", "inspect", "-f", "{{.Size}}", IMAGE], {
    encoding: "utf8",
  });
  return `${Math.round(Number(stdout) / 1e6)} MB`;
};

const releaseCheck = {
  area: "Deploying",
  name: "Release: the web image builds and starts",
  blank: true,
  needs: needsDocker,
  run: async ({ page }) => {
    const port = await freePort(4850),
      [file] = globSync("*.dockerfile", { cwd: RELEASE_DIR });
    try {
      await docker(["build", "-f", join(RELEASE_DIR, file), "--target", "web", "-t", IMAGE, "."], {
        cwd: PROJECT_DIR,
        log: "docker_release",
        timeout: BUILD_TIME,
      }).catch(notBuilt("docker_release"));
      await docker([
        ...["run", "-d", "--name", IMAGE, "--env-file", join(PROJECT_DIR, "docker", ".env")],
        ...["-p", `127.0.0.1:${port}:4000`, IMAGE],
      ]);
      const { current_node } = await answersAt(`http://localhost:${port}/nodes`);
      await evidence(page, "Release image", [
        ["Made by", "immutable -release live"],
        ["Image size", imageSize()],
        ["The app answers as", current_node],
      ]);
    } finally {
      await docker(["logs", IMAGE], { log: "docker_release_logs" }).catch(() => null);
      spawnSync("docker", ["rm", "-f", "-v", IMAGE], { stdio: "ignore" });
      spawnSync("docker", ["rmi", IMAGE], { stdio: "ignore" });
    }
  },
};

const hasTerraform = () =>
  spawnSync("terraform", ["version"], { stdio: "ignore" }).status === 0
    ? null
    : "Terraform is not installed";

const terraformDir = (cloud) =>
  join(
    RELEASE_DIR,
    readdirSync(RELEASE_DIR).find((name) => name.endsWith(`__${cloud}`)),
  );

const validate = async (cloud) => {
  const plugins = join(WORK_DIR, "terraform_plugins"),
    _folder = mkdirSync(plugins, { recursive: true }),
    options = {
      cwd: terraformDir(cloud),
      env: { TF_DATA_DIR: join(WORK_DIR, "terraform", cloud), TF_PLUGIN_CACHE_DIR: plugins },
    },
    noColor = "-no-color";
  await run("terraform", ["init", "-backend=false", "-input=false", noColor], {
    ...options,
    log: `terraform_init_${cloud}`,
  });
  await run("terraform", ["validate", noColor], { ...options, log: `terraform_validate_${cloud}` });
};

const terraformCheck = (cloud) => ({
  area: "Deploying",
  name: `Terraform: the ${cloud} files are valid`,
  blank: true,
  needs: hasTerraform,
  run: async ({ page }) => {
    await validate(cloud);
    await evidence(page, `Terraform for ${cloud}`, [
      ["Made by", `immutable -release live … -cloud ${cloud}`],
      ["terraform validate", "The configuration is valid"],
      ["Deployed", "No"],
    ]);
  },
});

const DOCKER_CHECKS = [
  composeCheck,
  releaseCheck,
  ...CLOUDS.map(terraformCheck),
  ...CLOUDS.map(cloudCheck),
];

export { DOCKER_CHECKS };
