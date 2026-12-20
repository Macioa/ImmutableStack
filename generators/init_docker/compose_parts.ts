/**
 * Shared YAML pieces for the docker compose files: the header, env blocks, shared build contexts, the Mailpit service and health checks.
 *
 * @module generators/init_docker/compose_parts
 * @example
 * ```ts
 * import { HEADER } from "@/generators/init_docker/compose_parts";
 * const yaml = `${HEADER("Compose for every component")}services:`;
 * ```
 */
import { AppData } from "@/readers/get_app_data";
import type { Component } from "@/readers/get_components";
import { CONTAINER_PORT, portEnvs } from "./docker_names";

const MAILPIT_UI_PORT = 8025;
const MAILPIT_SMTP_PORT = 1025;

const HEADER = (what: string) => `# ${what}
# Rewritten from config :imm_release_manager, components: each time immutable adds a component.
# Change the images in docker/components and docker/shared; this file is regenerated.
# Mailpit runs only with the dev profile (COMPOSE_PROFILES in .env); production leaves it out.
`;

const indent = (spaces: number) => (text: string) =>
  text
    .split("\n")
    .map((line) => (line ? `${" ".repeat(spaces)}${line}` : line))
    .join("\n");

const yamlEnv = (pairs: [string, string][]) =>
  pairs.map(([key, value]) => `${key}: "${value}"`).join("\n");

const portMappings = (mappings: string[]) =>
  mappings.map((mapping) => `    - "${mapping}"`).join("\n");

/** The build of one shared stage, from the umbrella root */
const sharedBuild = (file: string, target: string, args: string = "") => `build:
  context: ..
  dockerfile: docker/shared/${file}
  target: ${target}${args}`;

/**
 * Every Elixir build compiles the secrets in: docker/.env goes in as the build_env build secret
 */
const MIX_ENV_ARG = `
  args:
    MIX_ENV: \${MIX_ENV:-docker}
  secrets:
    - build_env`;

/** Top level of each compose file: the build secret the Elixir builds mount */
const BUILD_SECRETS = `secrets:
  build_env:
    file: .env`;

/**
 * Settings every app container reads: the host, and the Postgres login all databases share.
 * No SECRET_KEY_BASE: it is compiled into <App>.Secrets at build (build_env)
 */
const APP_ENV: [string, string][] = [
  ["PHX_HOST", "${PHX_HOST:-localhost}"],
  ["DATABASE_USER", "postgres"],
  ["DATABASE_PASSWORD", "postgres"],
];

const portEnv = (component: Component): [string, string][] =>
  portEnvs(component).map((env) => [env, `${CONTAINER_PORT}`]);

const POSTGRES_ENV: [string, string][] = [
  ["POSTGRES_USER", "postgres"],
  ["POSTGRES_PASSWORD", "postgres"],
];

const mailpitService = ({ AppNameSnake }: AppData) => `${AppNameSnake}_mailpit:
  ${sharedBuild("mailpit.dockerfile", "mailpit").split("\n").join("\n  ")}
  profiles: [dev]
  restart: unless-stopped
  ports:
    - "${MAILPIT_UI_PORT}:${MAILPIT_UI_PORT}"
    - "${MAILPIT_SMTP_PORT}:${MAILPIT_SMTP_PORT}"`;

const healthy = (services: string[]) =>
  services.length
    ? `depends_on:\n${services.map((s) => `  ${s}:\n    condition: service_healthy`).join("\n")}`
    : "";

export {
  HEADER,
  indent,
  yamlEnv,
  portMappings,
  sharedBuild,
  MIX_ENV_ARG,
  BUILD_SECRETS,
  APP_ENV,
  POSTGRES_ENV,
  portEnv,
  mailpitService,
  healthy,
};
