/**
 * Writes config/<env>/connections/<type>.exs files, each holding a connection type's groups, read at boot as <GROUP>_<KEY>. Existing files are left alone.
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
# Read by ${toUpperCamel(appName)}.Settings when the app starts, and named <GROUP>_<KEY> (email: [api_key: ""] is
# EMAIL_API_KEY). A value here wins over the env var of that name, which wins over Infisical; a blank
# one leaves it to them. With APP_ENV=prod this file is ignored: set the value in Infisical, or push
# it there with MIX_ENV=prod mix infisical.add_local_keys. Never commit real secrets.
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

/** A prod app takes these from its env vars only; the file still serves add_local_keys */
const infisicalReaders = (camel: string, env: ConfigEnv) =>
  env === "prod"
    ? `# How mix infisical.add_local_keys reaches the prod environment. The running app (APP_ENV=prod) ignores
# this file: give it INFISICAL_PROJECT_ID, INFISICAL_ENV and INFISICAL_SITE_URL as env vars.`
    : `# How ${camel}.Settings and mix infisical.add_local_keys reach Infisical in the ${env} environment. The env
# vars INFISICAL_PROJECT_ID, INFISICAL_ENV and INFISICAL_SITE_URL win over the values here.`;

const infisicalFile = (AppNameSnake: string, env: ConfigEnv) => `import Config

${infisicalReaders(toUpperCamel(AppNameSnake), env)}
# Never put a login here: dev uses mix infisical.login, servers INFISICAL_CLIENT_ID and
# INFISICAL_CLIENT_SECRET (a machine identity) or INFISICAL_TOKEN.
config :${AppNameSnake}, :infisical,
  site_url: "https://app.infisical.com",
  # Filled in by mix infisical.login: the project named after this app, found or created
  project_id: "",
  # The Infisical environment's slug
  env: "${infisicalSlug(env)}"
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

const PROXIES: ConnectionType = {
  type: "proxies",
  title: "Proxy",
  groups: ({ AppNameCamel }) => [
    {
      group: "trusted",
      comment: [
        `SECURITY WARNING: IP spoofing. Read ${AppNameCamel}.Plugs.ClientIp and ${AppNameCamel}.ClientIpEnv first.`,
      ],
      keys: [["proxies", ""]],
    },
    {
      group: "client_ip",
      comment: [],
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
