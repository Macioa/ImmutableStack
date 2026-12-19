/**
 * Adds libcluster topologies (hosts from the cluster connection config, CLUSTER_HOSTS or two local nodes), a Cluster.Supervisor and a ClusterMonitor to the core app's application.ex.
 *
 * @module injectors/init_phoenix/inject_cluster_to_application
 * @example
 * ```ts
 * import { inject_cluster_to_application } from "@/injectors/init_phoenix/inject_cluster_to_application";
 * await inject_cluster_to_application(appData);
 * ```
 */
import fs from "fs";
import path from "path";
import { inject_file, Injection, InjectType as T } from "../index";
import { AppData } from "../../readers/get_app_data";
import { toUpperCamel } from "../../utils/string";
import { CHILDREN_LIST_START as CHILDREN_START } from "@/injectors/shared/app_children";

const DNS_CLUSTER_CHILD = /\{DNSCluster,[^\n]*\n/;

const dnsClusterChild = (app: string) =>
  `      {DNSCluster, query: Application.get_env(:${app}, :dns_cluster_query) || :ignore},\n`;

const clusterChildren = (camel: string) =>
  `      {Cluster.Supervisor, [topologies, [name: ${camel}.ClusterSupervisor]]},
      ${camel}.ClusterMonitor,
`;

/**
 * CLUSTER_HOSTS: compiled into <App>.Secrets (env var, connections/cluster.exs or Infisical at
 * build) first, then the env var at start, then the two local nodes
 */
const topologies = (app: string) => `    cluster_hosts =
      (${toUpperCamel(app)}.Secrets.connection(:cluster, :cluster, :hosts) ||
         ${toUpperCamel(app)}.Utils.Env.present(System.get_env(), "CLUSTER_HOSTS") ||
         "a@localhost,b@localhost")
      |> ${toUpperCamel(app)}.Utils.Env.list()
      |> Enum.map(&String.to_atom/1)

    topologies = [
      ${app}: [
        strategy: Cluster.Strategy.Epmd,
        config: [hosts: cluster_hosts]
      ]
    ]

`;

/** Phoenix generates DNSCluster by default, so only Cluster.Supervisor marks an existing setup */
const childInjection = (content: string, app: string, camel: string): Injection =>
  DNS_CLUSTER_CHILD.test(content)
    ? [T.AFTER, DNS_CLUSTER_CHILD, clusterChildren(camel)]
    : [T.AFTER, CHILDREN_START, dnsClusterChild(app) + clusterChildren(camel)];

const inject_cluster_to_application = async ({ LibDir, AppNameCamel, AppNameSnake }: AppData) => {
  const file = path.join(LibDir, `lib/${AppNameSnake}/application.ex`),
    content = fs.readFileSync(file, "utf8"),
    injections: Injection[] = [
      [T.AFTER, /def start\(_type, _args\) do\s*\n/, topologies(AppNameSnake)],
      childInjection(content, AppNameSnake, AppNameCamel),
    ];

  if (content.includes("Cluster.Supervisor")) return [file];

  return inject_file({ file, injections }, "inject_cluster_to_application");
};

export { inject_cluster_to_application };
