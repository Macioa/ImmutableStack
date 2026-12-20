/**
 * Writes a docker compose file that runs each component isolated, with its own database.
 *
 * @module generators/init_docker/gen_dockercompose_isolated
 * @example
 * ```ts
 * import { gen_docker_compose_isolated } from "@/generators/init_docker/gen_dockercompose_isolated";
 * await gen_docker_compose_isolated(appData);
 * ```
 */
import { generateFile } from "@/generators/index";
import { AppData } from "@/readers/get_app_data";
import { toCAPS } from "@/utils/string";
import { get_components, type Component } from "@/readers/get_components";
import {
  CONTAINER_PORT,
  componentFile,
  baseStages,
  dbEnvPrefix,
  runnable,
  databases,
} from "./docker_names";
import {
  HEADER,
  indent,
  yamlEnv,
  sharedBuild,
  BUILD_SECRETS,
  MIX_ENV_ARG,
  APP_ENV,
  POSTGRES_ENV,
  portEnv,
  mailpitService,
  healthy,
} from "./compose_parts";

const STAGE_FILE: Record<string, string> = {
  elixir_build: "elixir.dockerfile",
  elixir_runtime: "elixir.dockerfile",
  node_runtime: "node.dockerfile",
};
const stageFile = (stage: string) => STAGE_FILE[stage] || "postgres.dockerfile";

/** Each shared stage is one service, built once however many components build FROM it */
const sharedService = (app: string) => (stage: string) =>
  `${app}_${stage}:
${indent(2)(sharedBuild(stageFile(stage), stage, stage === "elixir_build" ? MIX_ENV_ARG : ""))}
  scale: 0`;

/** The migrate service is the shared elixir_build, so the build is not repeated for it */
const stageService = (app: string, stage: string) =>
  stage === "elixir_build" ? `${app}_migrate` : `${app}_${stage}`;

const contexts = (app: string, component: Component) =>
  baseStages(component)
    .map((stage) => `${stage}: service:${stageService(app, stage)}`)
    .join("\n");

const componentBuild = (app: string, component: Component) => `build:
  context: ..
  dockerfile: docker/components/${componentFile(component)}
  target: ${component.name}
  additional_contexts:
${indent(4)(contexts(app, component))}${component.kind === "db" ? "" : "\n  secrets:\n    - build_env"}`;

/** Every database is its own server: <PREFIX>_DATABASE_HOST points each repo at it */
const dbHosts = (appData: AppData, components: Component[]): [string, string][] =>
  databases(components).map((db) => [`${dbEnvPrefix(appData, db)}_DATABASE_HOST`, db.app]);

/**
 * Web holds no UI here: its UI routes redirect to each UI's own container, and its Swagger signs
 * in on the auth container, each at its <NAME>_URL
 */
const componentUrls = (components: Component[], { name }: Component): [string, string][] =>
  name !== "web"
    ? []
    : runnable(components).flatMap((c, i): [string, string][] =>
        c.name !== "web"
          ? [[`${toCAPS(c.name)}_URL`, `http://localhost:${CONTAINER_PORT + i}`]]
          : [],
      );

const appService =
  (appData: AppData, components: Component[]) => (component: Component, i: number) =>
    `${component.app}:
${indent(2)(componentBuild(appData.AppNameSnake, component))}
  restart: unless-stopped
  environment:
${indent(4)(yamlEnv([...APP_ENV, ...dbHosts(appData, components), ...portEnv(component), ...componentUrls(components, component)]))}
  ports:
    - "${CONTAINER_PORT + i}:${CONTAINER_PORT}"
${indent(2)(`depends_on:\n  ${appData.AppNameSnake}_migrate:\n    condition: service_completed_successfully`)}`;

const dbService = (appData: AppData) => (component: Component, i: number) =>
  `${component.app}:
${indent(2)(componentBuild(appData.AppNameSnake, component))}
  restart: unless-stopped
  environment:
${indent(4)(yamlEnv(POSTGRES_ENV))}
  volumes:
    - ${component.app}_data:/var/lib/postgresql/data
  ports:
    - "${5432 + i}:5432"`;

/**
 * Releases hold no mix: migrations run once from the shared build before the components start
 */
const migrateService = (
  appData: AppData,
  components: Component[],
) => `${appData.AppNameSnake}_migrate:
${indent(2)(sharedBuild("elixir.dockerfile", "elixir_build", MIX_ENV_ARG))}
  command: mix ecto.migrate --no-compile
  environment:
${indent(4)(yamlEnv([...APP_ENV, ...dbHosts(appData, components)]))}
${indent(2)(healthy(databases(components).map(({ app }) => app)))}`;

const isolatedCompose = (appData: AppData, components: Component[]) => {
  const app = appData.AppNameSnake,
    stages = [...new Set(components.flatMap(baseStages))].filter(
      (stage) => stage !== "elixir_build",
    ),
    services = [
      migrateService(appData, components),
      ...stages.map(sharedService(app)),
      ...runnable(components).map(appService(appData, components)),
      ...databases(components).map(dbService(appData)),
      mailpitService(appData),
    ];
  return `${HEADER("Isolated: every component in its own container, every database on its own Postgres.")}
services:
${services.map(indent(2)).join("\n\n")}

volumes:
${databases(components)
  .map(({ app }) => `  ${app}_data:`)
  .join("\n")}

${BUILD_SECRETS}
`;
};

const gen_docker_compose_isolated = (
  appData: AppData,
  components: Component[] = get_components(appData),
) =>
  generateFile(
    {
      dir: appData.DockerDir,
      filename: "compose.isolated.yaml",
      content: isolatedCompose(appData, components),
    },
    "gen_docker_compose_isolated",
  );

export { gen_docker_compose_isolated };
