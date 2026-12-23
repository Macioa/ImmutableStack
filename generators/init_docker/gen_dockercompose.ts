/**
 * Writes the docker compose file for all components, with their servers, databases and Mailpit.
 *
 * One server holds every endpoint, so each Elixir component gets its own port in the one container.
 * One Postgres holds every database, with every aspect any of them needs. The dev service runs mix
 * against the mounted source and starts only through `run`.
 *
 * @module generators/init_docker/gen_dockercompose
 * @example
 * ```ts
 * import { gen_docker_compose } from "@/generators/init_docker/gen_dockercompose";
 * await gen_docker_compose(appData);
 * ```
 */
import { generateFile } from "@/generators/index";
import { AppData } from "@/readers/get_app_data";
import { get_components, type Component } from "@/readers/get_components";
import { CONTAINER_PORT, pgStage, databases } from "./docker_names";
import {
  HEADER,
  indent,
  yamlEnv,
  portMappings,
  sharedBuild,
  ENV_FILES,
  settingsSources,
  MIX_ENV_ARG,
  LOCAL_ENV,
  POSTGRES_ENV,
  mailpitService,
} from "./compose_parts";

/** One server holds every endpoint, each on its own port */
const endpointPorts = (components: Component[]) =>
  components.flatMap((component) => (component.port ? [{ component, port: component.port }] : []));

const serverEnv = (db: string): [string, string][] => [...LOCAL_ENV, ["DATABASE_HOST", db]];

const publishedPorts = (components: Component[]) =>
  portMappings(endpointPorts(components).map(({ port }) => `${port}:${port}`));

const serverService = (app: string, db: string, components: Component[]) => `${app}_server:
${indent(2)(sharedBuild("elixir.dockerfile", "elixir_server", MIX_ENV_ARG))}
  restart: unless-stopped
${indent(2)(settingsSources(serverEnv(db)))}
  ports:
${publishedPorts(components) || portMappings([`${CONTAINER_PORT}:${CONTAINER_PORT}`])}
  depends_on:
    ${db}:
      condition: service_healthy`;

const dbService = (db: string, components: Component[]) => `${db}:
${indent(2)(sharedBuild("postgres.dockerfile", pgStage(databases(components).flatMap(({ aspects }) => aspects))))}
  restart: unless-stopped
  environment:
${indent(4)(
  yamlEnv([
    ...POSTGRES_ENV,
    [
      "POSTGRES_DATABASES",
      databases(components)
        .map(({ app }) => app)
        .join(","),
    ],
  ]),
)}
  volumes:
    - ${db}_data:/var/lib/postgresql/data
  ports:
    - "5432:5432"`;

const devService = (app: string, db: string) => `${app}_dev:
${indent(2)(sharedBuild("elixir.dockerfile", "elixir_toolchain"))}
  profiles: [tools]
${indent(2)(ENV_FILES)}
  working_dir: /app
  volumes:
    - ../:/app:cached
    - dev_build:/app/_build
  environment:
${indent(4)(yamlEnv([["MIX_ENV", "docker"], ["NODE_ENV", "development"], ["DATABASE_HOST", db], ...LOCAL_ENV.slice(1)]))}
  ports:
    - "5173-5183:5173-5183"
  depends_on:
    - ${db}
  tty: true
  stdin_open: true`;

const singleCompose = (appData: AppData, components: Component[]) => {
  const app = appData.AppNameSnake,
    db = `${app}_db`,
    services = [
      serverService(app, db, components),
      dbService(db, components),
      mailpitService(appData),
      devService(app, db),
    ];
  return `${HEADER("Single server: the whole umbrella in one container, one Postgres holding every database.")}
services:
${services.map(indent(2)).join("\n\n")}

volumes:
  ${db}_data:
  dev_build:
`;
};

const gen_docker_compose = (appData: AppData, components: Component[] = get_components(appData)) =>
  generateFile(
    {
      dir: appData.DockerDir,
      filename: "compose.yaml",
      content: singleCompose(appData, components),
    },
    "gen_docker_compose",
  );

export { gen_docker_compose, serverEnv, endpointPorts, publishedPorts, dbService };
