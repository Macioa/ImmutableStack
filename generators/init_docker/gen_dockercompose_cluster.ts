/**
 * Writes a docker compose file that runs the app as a three node libcluster cluster behind an nginx load
 * balancer, and the load balancer's config.
 *
 * @module generators/init_docker/gen_dockercompose_cluster
 * @example
 * ```ts
 * import { gen_docker_compose_cluster } from "@/generators/init_docker/gen_dockercompose_cluster";
 * await gen_docker_compose_cluster(appData);
 * ```
 */
import { generateFiles } from "@/generators/index";
import { join } from "@/utils/path";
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
import { IMAGES } from "./docker_names";
import { serverEnv, endpointPorts, dbService } from "./gen_dockercompose";
import { nginxConf } from "./nginx_conf";

const NODES = [1, 2, 3];
const NGINX_CONF = "cluster.conf";
const DEFAULT_COOKIE = "immutable_dev_cookie";
const nodeName = (node: number) => `node${node}`;
// libcluster (CLUSTER_HOSTS) joins the nodes by name
const clusterHosts = () => NODES.map((node) => `app@${nodeName(node)}`).join(",");

const serviceName = (app: string) => (node: number) => `${app}_${nodeName(node)}`;

// The load balancer holds the endpoints' own ports; each node is also reachable alone, from this
// machine only, 100 host ports apart
const hostPort = (port: number, node: number) => port + node * 100;

// Where the browser reaches the other endpoints (<NAME>_URL): on the load balancer
const endpointUrls = (components: Component[]): [string, string][] =>
  endpointPorts(components)
    .filter(({ component }) => component.name !== "web")
    .map(({ component, port }) => [
      `${component.name.toUpperCase()}_URL`,
      `http://localhost:${port}`,
    ]);

// A fixed address, so the nodes can trust the load balancer's and no other
const SUBNET = "10.213.77";
const NGINX_IP = `${SUBNET}.250`;

// The load balancer's IP would otherwise be every request's (<App>.Plugs.ClientIp). Docker and LAN
// clients have private IPs
const CLIENT_IP_ENV: [string, string][] = [
  ["TRUSTED_PROXIES", `${NGINX_IP},\${TRUSTED_PROXIES:-}`],
  ["CLIENT_IP_HEADER", "${CLIENT_IP_HEADER:-x-real-ip}"],
  ["CLIENT_IP_RANGES", "${CLIENT_IP_RANGES-10.0.0.0/8,172.16.0.0/12,192.168.0.0/16}"],
];

const SPOOFING_WARNING = `#
# !! SECURITY WARNING: IP SPOOFING !!
# The nodes believe the client IP header of the load balancer (${NGINX_IP}) and of any TRUSTED_PROXIES
# in .env. List only your own proxies there, and only a CLIENT_IP_HEADER they overwrite or append to:
# otherwise anyone can fake their IP and get past the sign-in lockout, rate limiters and IP bans.
# The nodes' own ports stay on 127.0.0.1, so all outside traffic is forced through nginx.
# Behind a CDN or another load balancer, set in .env: TRUSTED_PROXIES=<its ranges>,
# CLIENT_IP_HEADER=x-forwarded-for and CLIENT_IP_RANGES= (empty).
`;

// The single server as one node: every node gets the same endpoints
const nodeService = (app: string, db: string, components: Component[]) => (node: number) =>
  `${serviceName(app)(node)}:
  image: ${app}/server
  pull_policy: never
  hostname: ${nodeName(node)}
  restart: unless-stopped
  command: elixir --sname app --cookie \${CLUSTER_COOKIE:-${DEFAULT_COOKIE}} -S mix phx.server --no-compile --no-deps-check
  environment:
${indent(4)(yamlEnv([...serverEnv(db, components), ["CLUSTER_HOSTS", clusterHosts()], ...endpointUrls(components), ...CLIENT_IP_ENV]))}
  ports:
${endpointPorts(components)
  .map(({ port }) => `    - "127.0.0.1:${hostPort(port, node)}:${port}"`)
  .join("\n")}
  depends_on:
    ${app}_migrate:
      condition: service_completed_successfully`;

// The one address of the cluster: every endpoint on its own port, spread over the nodes
const nginxService = (app: string, components: Component[]) => `${app}_nginx:
  image: ${IMAGES.nginx}
  restart: unless-stopped
  volumes:
    - ./nginx/${NGINX_CONF}:/etc/nginx/conf.d/default.conf:ro
  ports:
${endpointPorts(components)
  .map(({ port }) => `    - "${port}:${port}"`)
  .join("\n")}
  depends_on:
${NODES.map((node) => `    - ${serviceName(app)(node)}`).join("\n")}
  networks:
    default:
      ipv4_address: ${NGINX_IP}`;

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
      nginxService(app, components),
      dbService(db, components),
      mailpitService(appData),
    ];
  return `${HEADER(`Cluster: the single server as ${NODES.length} clustered nodes behind an nginx load balancer, one Postgres holding every database.`)}${SPOOFING_WARNING}
services:
${services.map(indent(2)).join("\n\n")}

networks:
  default:
    ipam:
      config:
        - subnet: ${SUBNET}.0/24

volumes:
  ${db}_data:

${BUILD_SECRETS}
`;
};

const gen_docker_compose_cluster = (
  appData: AppData,
  components: Component[] = get_components(appData),
) =>
  generateFiles(
    [
      [appData.DockerDir, "compose.cluster.yaml", clusterCompose(appData, components)],
      [
        join(appData.DockerDir, "nginx"),
        NGINX_CONF,
        nginxConf(
          NODES.map(serviceName(appData.AppNameSnake)),
          endpointPorts(components).map(({ port }) => port),
        ),
      ],
    ],
    "gen_docker_compose_cluster",
  );

export { gen_docker_compose_cluster };
