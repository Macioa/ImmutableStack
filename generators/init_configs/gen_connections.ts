/**
 * Writes config/<env>/connections/<type>.exs files, each holding a connection type's groups whose env var fallback is <GROUP>_<KEY>. Existing files are left alone.
 *
 * @module generators/init_configs/gen_connections
 * @example
 * ```ts
 * import { gen_all_env_connections } from "@/generators/init_configs/gen_connections";
 * await gen_all_env_connections(appData);
 * ```
 */
import { existsSync } from "fs";
import { generateFile } from "@/generators/index";
import { AppData } from "@/readers/get_app_data";
import { groupBlock, KeyGroup } from "@/generators/init_configs/gen_keys";
import { toUpperCamel } from "@/utils/string";
import { CONFIG_ENVS, ConfigEnv, envConnectionFile, envConnectionsDir } from "@/utils/config_paths";

/**
 * A connection type: config/<env>/connections/<type>.exs holds config :app, :connections, <type>: [...]
 * Its groups name the same env vars as before, <GROUP>_<KEY>, e.g. cluster.hosts -> CLUSTER_HOSTS
 */
type ConnectionType = {
  type: string;
  title: string;
  groups: (appData: AppData, env: ConfigEnv) => KeyGroup[];
};

const connectionsHeader = (appName: string, env: ConfigEnv, title: string) => `import Config

# ${title} connection settings for the ${env} environment.
#
# Compiled into ${toUpperCamel(appName)}.Secrets at build time, never read by the running app. Resolved once,
# when the app compiles: the environment variable <GROUP>_<KEY> (e.g. cluster: [hosts: ""] ->
# CLUSTER_HOSTS), then the value written here, then Infisical, then the built-in default.
# mix infisical.add_local_keys pushes the values written here. Never commit real passwords.
`;

const connectionsFile = (
  appName: string,
  env: ConfigEnv,
  type: string,
  title: string,
  groups: KeyGroup[],
) =>
  `${connectionsHeader(appName, env, title)}
config :${appName}, :connections,
  ${type}: [
${groups.map(groupBlock).join(",\n\n")}
  ]
`;

/** Never overwrite a connections file: it may already hold pasted settings */
const gen_connection_file = (
  appData: AppData,
  env: ConfigEnv,
  { type, title, groups }: ConnectionType,
) =>
  existsSync(envConnectionFile(appData.UmbrellaDir, env, type))
    ? [envConnectionFile(appData.UmbrellaDir, env, type)]
    : generateFile(
        {
          dir: envConnectionsDir(appData.UmbrellaDir, env),
          filename: `${type}.exs`,
          content: connectionsFile(appData.AppNameSnake, env, type, title, groups(appData, env)),
        },
        "gen_connections",
      );

/** Adds a group before the type's closing bracket, unless the file already has it */
const withConnectionGroup = (group: KeyGroup) => (content: string) =>
  new RegExp(`\\n\\s*${group.group}: \\[`).test(content)
    ? content
    : `${content.trimEnd().replace(/\n\s*\]$/, "")},\n\n${groupBlock(group)}\n  ]\n`;

/** Infisical slug per env: only prod reads the prod environment */
const infisicalSlug = (env: ConfigEnv) => (env === "prod" ? "prod" : "dev");

const infisicalAuth = (camel: string, env: ConfigEnv) =>
  env === "dev"
    ? `# Auth: the saved browser session. mix infisical.pull logs in and rebuilds ${camel}.Secrets.`
    : `# Auth: INFISICAL_CLIENT_ID, INFISICAL_CLIENT_SECRET and INFISICAL_PROJECT_ID, given to the
# build (a Docker build secret), never to the running app. Unset means nothing is pulled.`;

const infisicalFile = (AppNameSnake: string, env: ConfigEnv) => `import Config

# Infisical connection for the ${env} environment. Every blank key in external_service_keys/ and
# every blank setting in the other connections/ files is pulled from Infisical when the app
# compiles, as <GROUP>_<KEY> (e.g. email: [api_key: ""] -> EMAIL_API_KEY), into ${toUpperCamel(AppNameSnake)}.Secrets.
${infisicalAuth(toUpperCamel(AppNameSnake), env)}
infisical_base_url = System.get_env("INFISICAL_API_URL", "https://app.infisical.com")

config :${AppNameSnake}, :infisical,
  base_url: infisical_base_url,
  # Filled in on the first dev compile with a saved login: the project named after this app, found or created
  # in Infisical (or set INFISICAL_PROJECT_ID)
  project_id: System.get_env("INFISICAL_PROJECT_ID", ""),
  # Infisical environment slug (or set INFISICAL_ENVIRONMENT)
  environment: "${infisicalSlug(env)}"
`;

/** Never overwrite: the project id may already be pasted in */
const gen_infisical_connection = ({ UmbrellaDir, AppNameSnake }: AppData, env: ConfigEnv) =>
  existsSync(envConnectionFile(UmbrellaDir, env, "infisical"))
    ? [envConnectionFile(UmbrellaDir, env, "infisical")]
    : generateFile(
        {
          dir: envConnectionsDir(UmbrellaDir, env),
          filename: "infisical.exs",
          content: infisicalFile(AppNameSnake, env),
        },
        "gen_connections",
      );

/** libcluster's node list, read in the core app's application.ex */
const CLUSTER: ConnectionType = {
  type: "cluster",
  title: "Cluster",
  groups: () => [
    {
      group: "cluster",
      comment: [
        "Nodes to join, comma separated (e.g. a@host1,b@host2). Blank: a@localhost,b@localhost",
      ],
      keys: [["hosts", ""]],
    },
  ],
};

/** The proxies in front of the app, for its clients' IPs (<App>.ClientIpEnv): TRUSTED_PROXIES, CLIENT_IP_HEADER, CLIENT_IP_RANGES */
const PROXIES: ConnectionType = {
  type: "proxies",
  title: "Proxy",
  groups: () => [
    {
      group: "trusted",
      comment: [
        "!! SECURITY WARNING: IP SPOOFING !!",
        "The app believes client_ip's header from any proxy listed here: whoever can change these values,",
        "here or in Infisical, can let anyone fake their IP past the sign-in lockout, rate limiters and",
        "IP bans. List only your own proxies, never a range users connect from. In Infisical, keep",
        "TRUSTED_PROXIES, CLIENT_IP_HEADER and CLIENT_IP_RANGES in a folder only admins can write to",
        "(every folder is read).",
        "",
        "The exception to the order above: the same env vars on the running container win over",
        "these values, so a wrong list is fixed by a restart. TRUSTED_PROXIES there is the exact list.",
        "",
        "IPs or CIDR ranges, comma separated: your load balancer or CDN. Cloud Run's and Azure Container",
        "Apps' own proxies are added in prod when the app detects them.",
      ],
      keys: [["proxies", ""]],
    },
    {
      group: "client_ip",
      comment: [
        "header: one your proxy overwrites or appends to. Blank: x-real-ip, or x-forwarded-for on",
        "Cloud Run and Container Apps.",
        "ranges: private ranges users connect from (a VPN), or those users can fake their IP",
      ],
      keys: [
        ["header", ""],
        ["ranges", ""],
      ],
    },
  ],
};

/** The options ImmReleaseManager.Db reads, as DATABASE_<OPTION> or <NAME>_DATABASE_<OPTION> */
const DATABASE_OPTIONS = [
  "host",
  "port",
  "user",
  "password",
  "name",
  "pool_size",
  "ssl",
  "ssl_ca",
  "ipv6",
  "url",
];

const SHARED_DATABASE_GROUP: KeyGroup = {
  group: "database",
  comment: [
    "Shared by every database (DATABASE_<OPTION>); a database's own group overrides it.",
    "No name: a shared name would merge databases on one server.",
  ],
  keys: DATABASE_OPTIONS.filter((option) => option !== "name").map((option) => [option, ""]),
};

/** AUTH -> auth_database: [host: ""] -> AUTH_DATABASE_HOST */
const databaseGroup = (EnvPrefix: string): KeyGroup => ({
  group: `${EnvPrefix.toLowerCase()}_database`,
  comment: [
    `${EnvPrefix}_DATABASE_<OPTION>: overrides the shared database group for this database`,
  ],
  keys: DATABASE_OPTIONS.map((option) => [option, ""]),
});

const databasesConnection = (EnvPrefix: string): ConnectionType => ({
  type: "databases",
  title: "Database",
  groups: () => [SHARED_DATABASE_GROUP, databaseGroup(EnvPrefix)],
});

const gen_all_env_connections = (appData: AppData) =>
  Promise.all(
    CONFIG_ENVS.flatMap((env) => [
      gen_infisical_connection(appData, env),
      gen_connection_file(appData, env, CLUSTER),
      gen_connection_file(appData, env, PROXIES),
    ]),
  );

export {
  ConnectionType,
  connectionsFile,
  databaseGroup,
  databasesConnection,
  gen_all_env_connections,
  gen_connection_file,
  SHARED_DATABASE_GROUP,
  withConnectionGroup,
};
