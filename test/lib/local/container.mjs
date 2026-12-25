/**
 * Runs a script of the sample in a Linux container, for what has no Windows build: Kafka's client
 * needs crc32cer, which only compiles on Linux and macOS. The image is the one the single server
 * compose builds. It shares the Kafka container's network and uses this computer's Postgres.
 *
 * @module test/lib/local/container
 * @example
 * ```js
 * import { runInContainer } from "./container.mjs";
 * const { file } = await runInContainer("C:/work/kafka.exs", "script_kafka", env);
 * ```
 */
import { join } from "node:path";
import { PROJECT_DIR } from "../paths.mjs";
import { KAFKA, KAFKA_INSIDE_PORT, docker } from "./services.mjs";

const IMAGE = "imm_e2e_elixir";
const DOCKERFILE = join(PROJECT_DIR, "docker", "shared", "elixir.dockerfile");
const HOST = "host.docker.internal";
/** A first build downloads and compiles everything inside the image */
const BUILD_TIME = 40 * 60_000;

/** The same settings, with this computer's servers at the address containers know */
const insideEnv = (env) => ({
  ...env,
  DATABASE_HOST: HOST,
  INFISICAL_SITE_URL: env.INFISICAL_SITE_URL.replace("localhost", HOST),
  KAFKA_PORT: String(KAFKA_INSIDE_PORT),
});

const buildImage = () =>
  docker(
    [
      ...["build", "-f", DOCKERFILE, "--target", "elixir_build"],
      ...["--build-arg", "MIX_ENV=docker", "-t", IMAGE, "."],
    ],
    { cwd: PROJECT_DIR, log: "docker_kafka_client", timeout: BUILD_TIME },
  );

/** Only names are in the command, so no value shows in a process list or a log */
const runInContainer = async (script, log, env) => {
  const inside = insideEnv(env),
    _built = await buildImage();
  return docker(
    [
      ...["run", "--rm", "--network", `container:${KAFKA}`, "-v", `${script}:/e2e.exs:ro`],
      ...Object.keys(inside).flatMap((name) => ["-e", name]),
      ...[IMAGE, "mix", "run", "--no-compile", "--no-deps-check", "--no-start", "/e2e.exs"],
    ],
    { log, env: inside },
  );
};

export { runInContainer };
