/**
 * Shared YAML pieces for the docker compose files: the header, env blocks, shared build contexts, the Mailpit service and health checks.
 *
 * No image holds a setting: an Elixir container reads them as it starts, from docker/.env and
 * .env.local, its env and the env's mounted config files (settingsSources).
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
import { CONTAINER_PORT } from "./docker_names";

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

const sharedBuild = (file: string, target: string, args: string = "") => `build:
  context: ..
  dockerfile: docker/shared/${file}
  target: ${target}${args}`;

const MIX_ENV_ARG = `
  args:
    MIX_ENV: \${MIX_ENV:-docker}`;

/** .env is in git; .env.local is not, so the Infisical login goes there */
const ENV_FILES = `env_file:
  - .env
  - path: .env.local
    required: false`;

const CONFIG_DIR = "config/${MIX_ENV:-docker}";

/**
 * What <App>.Settings reads as an Elixir container starts: the env files, the env below, and the
 * env's own config files, mounted because no image holds them. MIX_ENV=prod is APP_ENV=prod unless
 * .env says otherwise, and then only the Infisical login counts.
 */
const settingsSources = (env: [string, string][]) => `${ENV_FILES}
environment:
  MIX_ENV: \${MIX_ENV:-docker}
  APP_ENV: \${APP_ENV:-\${MIX_ENV:-local}}
${indent(2)(yamlEnv(env))}
volumes:
  - ../${CONFIG_DIR}/external_service_keys:/app/${CONFIG_DIR}/external_service_keys:ro
  - ../${CONFIG_DIR}/connections:/app/${CONFIG_DIR}/connections:ro`;

const LOCAL_ENV: [string, string][] = [
  ["PHX_HOST", "${PHX_HOST:-localhost}"],
  ["DATABASE_USER", "postgres"],
  ["DATABASE_PASSWORD", "postgres"],
];

/** An Elixir endpoint listens on its own port; a Node server is told which */
const portEnv = ({ kind }: Component): [string, string][] =>
  kind === "ui" ? [["PORT", `${CONTAINER_PORT}`]] : [];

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
  ENV_FILES,
  settingsSources,
  LOCAL_ENV,
  POSTGRES_ENV,
  portEnv,
  mailpitService,
  healthy,
};
