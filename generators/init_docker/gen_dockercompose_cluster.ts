/**
 * Writes a docker compose file that runs the app as a three node libcluster cluster.
 *
 * @module generators/init_docker/gen_dockercompose_cluster
 * @example
 * ```ts
 * import { gen_docker_compose_cluster } from "@/generators/init_docker/gen_dockercompose_cluster";
 * await gen_docker_compose_cluster(appData);
 * ```
 */
import { generateFile } from "@/generators/index";
import { AppData } from "@/readers/get_app_data";
import { get_components, type Component } from "@/readers/get_components";
import {
  HEADER,
  indent,
  yamlEnv,
  sharedBuild,
  MIX_ENV_ARG,
  BUILD_SECRETS,
  mailpitService,
} from "./compose_parts";
import { serverEnv, endpointPorts, dbService } from "./gen_dockercompose";

const NODES = [1, 2, 3];
const DEFAULT_COOKIE = "immutable_dev_cookie";
const nodeName = (node: number) => `node${node}`;
// libcluster (CLUSTER_HOSTS) joins the nodes by name
const clusterHosts = () => NODES.map((node) => `app@${nodeName(node)}`).join(",");

const hostPort = (port: number, node: number) => port + (node - 1) * 100;

// Where the browser reaches this node's other endpoints (<NAME>_URL): its Swagger signs in on its
// own auth, not node 1's
const nodeUrls = (components: Component[], node: number): [string, string][] =>
  endpointPorts(components)
    .filter(({ component }) => component.name !== "web")
    .map(({ component, port }) => [
      `${component.name.toUpperCase()}_URL`,
      `http://localhost:${hostPort(port, node)}`,
    ]);

// The single server as one node: every node gets the same endpoints, 100 host ports apart
const nodeService = (app: string, db: string, components: Component[]) => (node: number) =>
  `${app}_${nodeName(node)}:
  image: ${app}/server
  pull_policy: never
  hostname: ${nodeName(node)}
  restart: unless-stopped
  command: elixir --sname app --cookie \${CLUSTER_COOKIE:-${DEFAULT_COOKIE}} -S mix phx.server --no-compile --no-deps-check
  environment:
${indent(4)(yamlEnv([...serverEnv(db, components), ["CLUSTER_HOSTS", clusterHosts()], ...nodeUrls(components, node)]))}
  ports:
${endpointPorts(components)
  .map(({ port }) => `    - "${hostPort(port, node)}:${port}"`)
  .join("\n")}
  depends_on:
    ${app}_migrate:
      condition: service_completed_successfully`;

// Builds the server image once for every node, and migrates once before they start
const migrateService = (app: string, db: string, components: Component[]) => `${app}_migrate:
  image: ${app}/server
${indent(2)(sharedBuild("elixir.dockerfile", "elixir_server", MIX_ENV_ARG))}
  command: mix ecto.migrate --no-compile
  environment:
${indent(4)(yamlEnv(serverEnv(db, components)))}
  depends_on:
    ${db}:
      condition: service_healthy`;

const clusterCompose = (appData: AppData, components: Component[]) => {
  const app = appData.AppNameSnake,
    db = `${app}_db`,
    services = [
      migrateService(app, db, components),
      ...NODES.map(nodeService(app, db, components)),
      dbService(db, components),
      mailpitService(appData),
    ];
  return `${HEADER(`Cluster: the single server as ${NODES.length} clustered nodes, one Postgres holding every database.`)}
services:
${services.map(indent(2)).join("\n\n")}

volumes:
  ${db}_data:

${BUILD_SECRETS}
`;
};

const gen_docker_compose_cluster = (
  appData: AppData,
  components: Component[] = get_components(appData),
) =>
  generateFile(
    {
      dir: appData.DockerDir,
      filename: "compose.cluster.yaml",
      content: clusterCompose(appData, components),
    },
    "gen_docker_compose_cluster",
  );

export { gen_docker_compose_cluster };
