/**
 * Injectors for add_db: the database app in the umbrella mix, its dep, root and env config and its component entry.
 *
 * @module injectors/add_db/index
 * @example
 * ```ts
 * import { inject_db_to_umbrella_mix, inject_db_component } from "@/injectors/add_db";
 * inject_db_to_umbrella_mix(dbData);
 * inject_db_component(dbData);
 * ```
 */
import { existsSync } from "fs";
import { join } from "@/utils/path";
import { append_once, inject_file, Injection, InjectType as T } from "..";
import { CONFIG_ENVS, ConfigEnv, envConfigFile, envConnectionFile } from "@/utils/config_paths";
import {
  databaseGroup,
  databasesConnection,
  gen_connection_file,
  SHARED_DATABASE_GROUP,
  withConnectionGroup,
} from "@/generators/init_configs/gen_connections";
import { db } from "@/utils/database";
import { DbAppData } from "@/utils/db_names";

import { ECTO_ERRORS_POT, ECTO_ERRORS_PO, ECTO_AGENTS_RULES, repoMetrics } from "./phx_ecto_extras";
import { inject_component_to_config } from "@/injectors/release/inject_components_config";

// Every injection here is a function that returns the content unchanged when its part is
// already there, so add_db can run again over the same project.
const replaceAll = (fn: (content: string) => string): Injection[] => [[T.REPLACE, /[\s\S]*/, fn]];
const injectIf = (file: string, fn: (content: string) => string, caller: string) =>
  existsSync(file)
    ? inject_file({ file, injections: replaceAll(fn) }, caller)
    : Promise.resolve([]);

const repoConfigKey = ({ OtpApp, Repo }: DbAppData) => `config :${OtpApp}, ${Repo},`;

// An umbrella apps list with `:otpApp` added
const appendApp = (apps: string, otpApp: string) =>
  [
    ...apps
      .split(",")
      .map((a) => a.trim())
      .filter(Boolean),
    `:${otpApp}`,
  ].join(", ");

// mix test.db from the umbrella root runs in the test env, as mix test does
const withTestDbEnv = (content: string) =>
  content.includes(`"test.db": :test`)
    ? content
    : content.replace(/preferred_envs: \[/, `preferred_envs: ["test.db": :test, `);

// apps: [:my_app, :my_app_web] in the umbrella mix.exs
const inject_db_to_umbrella_mix = ({ UmbrellaDir, OtpApp }: DbAppData) =>
  injectIf(
    join(UmbrellaDir, "mix.exs"),
    (content) =>
      withTestDbEnv(content).replace(/apps:\s*\[([^\]]*)\]/, (all, apps: string) =>
        apps.includes(`:${OtpApp}`) ? all : `apps: [${appendApp(apps, OtpApp)}]`,
      ),
    "inject_db_to_umbrella_mix",
  );

// mix test runs only tests that need no database. An app's test.db alias creates and migrates each
// database its tests use, named with -r (only a database's own app lists its repo in ecto_repos, so
// umbrella ecto tasks run each repo once), then runs every test, :db ones included
const TEST_ALIAS = `"test.db": ["ecto.create --quiet", "ecto.migrate --quiet", "test --include db"]`;
const withTestAlias = (content: string) =>
  /"test\.db": \["ecto\.create/.test(content)
    ? content
    : content.replace(/(\n(\s*)setup: \["deps\.get"[^\]]*\])/, `$1,\n$2${TEST_ALIAS}`);
const withTestRepo = (Repo: string) => (content: string) =>
  new RegExp(`-r ${Repo.replace(/\./g, "\\.")}\\b`).test(content)
    ? content
    : withTestAlias(content).replace(
        /("ecto\.(?:create|migrate) --quiet[^"]*)"/g,
        `$1 -r ${Repo}"`,
      );

// An app that uses the database depends on it, so the database starts first and joins its releases
const withDbDep = (OtpApp: string) => (content: string) =>
  content.includes(`{:${OtpApp}, in_umbrella: true}`)
    ? content
    : content.replace(/(defp deps do\s*\n\s*\[)/, `$1\n      {:${OtpApp}, in_umbrella: true},`);

const inject_db_dep = ({ OtpApp, Repo }: DbAppData, appDir: string) =>
  injectIf(
    join(appDir, "mix.exs"),
    (content) => withTestRepo(Repo)(withDbDep(OtpApp)(content)),
    "inject_db_dep",
  );

const withEctoRepos =
  ({ OtpApp, Repo }: DbAppData) =>
  (content: string) =>
    new RegExp(`config :${OtpApp},\\s*ecto_repos:`).test(content)
      ? content
      : content.replace(
          /(\n# Configures the endpoint|\nconfig :logger)/,
          `\nconfig :${OtpApp},\n  ecto_repos: [${Repo}]\n$1`,
        );

// The first database with an aspect backs that aspect's adapter (MyApp.TimeSeries, MyApp.Vector)
const ADAPTER_MODULE = { time_series: "TimeSeries", vector: "Vector" };
const withAdapterRepos =
  ({ Aspects, AppNameSnake, AppNameCamel, Repo }: DbAppData) =>
  (content: string) =>
    Aspects.reduce((acc, aspect) => {
      const key = `config :${AppNameSnake}, ${AppNameCamel}.${ADAPTER_MODULE[aspect]},`;
      return acc.includes(key)
        ? acc
        : acc.replace(
            /(\nconfig :logger)/,
            `\n# ${aspect} adapter: another store needs only adapter: <module>\n${key} repo: ${Repo}\n$1`,
          );
    }, content);

const inject_db_config_root = (dbData: DbAppData) =>
  injectIf(
    join(dbData.UmbrellaDir, "config/config.exs"),
    (content) => withAdapterRepos(dbData)(withEctoRepos(dbData)(content)),
    "inject_db_config_root",
  );

// components: [..., auth_db: {:my_app_auth_db, db: [:vector]}]
const inject_db_component = (dbData: DbAppData) => {
  const { Component, OtpApp, Aspects } = dbData,
    value = `{:${OtpApp}, db: [${Aspects.map((a) => `:${a}`).join(", ")}]}`;
  return inject_component_to_config(dbData, { name: Component, app: OtpApp, value });
};

// SQLite tuning (WAL, busy timeout) for added databases, as the auth database had; the main one keeps phx.new's
const tuning = ({ Database, Main }: DbAppData) => (Main ? "" : db(Database).authRepoTuning);

const devBlock = (dbData: DbAppData) => {
  const { connection } = db(dbData.Database),
    authRepoTuning = tuning(dbData);
  return `
# ${dbData.Name} database (immutable -add_db)
${repoConfigKey(dbData)}
  ${authRepoTuning}${connection(dbData.OtpApp)}
  stacktrace: true,
  show_sensitive_data_on_connection_error: true,
  pool_size: 10
`;
};

const testBlock = (dbData: DbAppData) => {
  const { connection } = db(dbData.Database),
    authRepoTuning = tuning(dbData),
    name = `${dbData.OtpApp}_test#{System.get_env("MIX_TEST_PARTITION")}`;
  return `
# ${dbData.Name} database (immutable -add_db). MIX_TEST_PARTITION splits it for partitioned CI runs.
${repoConfigKey(dbData)}
  ${authRepoTuning}${connection(name)}
  pool: Ecto.Adapters.SQL.Sandbox,
  pool_size: System.schedulers_online() * 2
`;
};

// The docker env runs Postgres in compose, whatever the dev database is
const dockerBlock = (dbData: DbAppData) => `
# ${dbData.Name} database (immutable -add_db)
${repoConfigKey(dbData)}
  username: "postgres",
  password: "postgres",
  hostname: "${dbData.AppNameSnake}_db",
  database: "${dbData.OtpApp}",
  stacktrace: true,
  show_sensitive_data_on_connection_error: true,
  pool_size: 10
`;

const prodBlock = (dbData: DbAppData) => `
# ${dbData.Name} database (immutable -add_db): its connection comes from config/runtime.exs
${repoConfigKey(dbData)} database: "${dbData.OtpApp}", ssl: true
`;

const appendIfPresent = (file: string, marker: string, block: string, caller: string) =>
  existsSync(file) ? append_once(file, marker, block, caller) : Promise.resolve([]);

const ENV_BLOCKS: [ConfigEnv, (dbData: DbAppData) => string][] = [
  ["dev", devBlock],
  ["test", testBlock],
  ["docker", dockerBlock],
  ["prod", prodBlock],
];

const inject_db_env_configs = (dbData: DbAppData) =>
  Promise.all(
    ENV_BLOCKS.map(([env, block]) =>
      appendIfPresent(envConfigFile(dbData.UmbrellaDir, env), repoConfigKey(dbData), block(dbData), `inject_db_${env}_config`),
    ),
  ).then((files) => files.flat());

// Every env reads each database's connection at boot through ImmReleaseManager.Db: DATABASE_<OPTION>
// shared by every database, <NAME>_DATABASE_<OPTION> overriding it for one. Moving a database onto or
// off a shared server is then an env change only. A release without the repo (tree shaken out) skips it.
// A setting in config/<env>/connections/databases.exs (or pulled from Infisical) wins over the env var
const RUNTIME_DB_HELPER = `# Databases: DATABASE_<OPTION> is shared by every database, <NAME>_DATABASE_<OPTION> overrides
# it for one (e.g. DATABASE_HOST, AUTH_DATABASE_HOST). A value in connections/databases.exs, or
# pulled from Infisical, wins over the env var. Only releases that hold a repo configure it.
db = fn prefix ->
  ImmReleaseManager.Db.config(
    prefix,
    [
      skip: if(config_env() == :test, do: [:pool_size], else: []),
      required: if(config_env() == :prod, do: [:hostname], else: [])
    ],
    Map.merge(System.get_env(), connection_env)
  )
end
`;

const runtimeLine = ({ OtpApp, Repo, EnvPrefix }: DbAppData) =>
  `if Code.ensure_loaded?(${Repo}), do: config(:${OtpApp}, ${Repo}, db.("${EnvPrefix}"))\n`;

// The helper goes once, just before the prod-only block
const withRuntimeHelper = (content: string) =>
  content.includes("ImmReleaseManager.Db.config(")
    ? content
    : content.replace(
        /\nif config_env\(\) == :prod do\n/,
        (prod) => `\n${RUNTIME_DB_HELPER}${prod}`,
      );

// Each database's line follows the helper and the lines already there
const withRuntimeLine = (dbData: DbAppData) => (content: string) =>
  content.includes(`config(:${dbData.OtpApp}, ${dbData.Repo},`)
    ? content
    : content.replace(
        /(\ndb = fn prefix ->\n[\s\S]*?\nend\n(?:if Code\.ensure_loaded\?[^\n]*\n)*)/,
        (block) => `${block}${runtimeLine(dbData)}`,
      );

const inject_db_runtime_config = (dbData: DbAppData) =>
  injectIf(
    join(dbData.UmbrellaDir, "config/runtime.exs"),
    (content) => withRuntimeLine(dbData)(withRuntimeHelper(content)),
    "inject_db_runtime_config",
  );

// config/<env>/connections/databases.exs: the shared database group once, then one group per
// database, so its settings are pulled from Infisical as <NAME>_DATABASE_<OPTION>
const withDatabaseGroups =
  ({ EnvPrefix }: DbAppData) =>
  (content: string) =>
    withConnectionGroup(databaseGroup(EnvPrefix))(
      withConnectionGroup(SHARED_DATABASE_GROUP)(content),
    );

const inject_db_connection = (dbData: DbAppData, env: ConfigEnv) =>
  existsSync(envConnectionFile(dbData.UmbrellaDir, env, "databases"))
    ? injectIf(
        envConnectionFile(dbData.UmbrellaDir, env, "databases"),
        withDatabaseGroups(dbData),
        "inject_db_connections",
      )
    : gen_connection_file(dbData, env, databasesConnection(dbData.EnvPrefix));

const inject_db_connections = (dbData: DbAppData) =>
  Promise.all(CONFIG_ENVS.map((env) => inject_db_connection(dbData, env))).then((files) =>
    files.flat(),
  );

// The main database also brings what phx.new adds with Ecto: sandboxed tests and the repo check.
// The sandbox starts only when :db tests run (mix test.db), so mix test needs no database.
const sandboxBlock = (Repo: string) =>
  `\nif :db in ExUnit.configuration()[:include] do\n  Ecto.Adapters.SQL.Sandbox.mode(${Repo}, :manual)\nend\n`;
const withSandbox = (Repo: string) => (content: string) =>
  content.includes(`Sandbox.mode(${Repo},`)
    ? content
    : content.replace(/(ExUnit\.start\([^\n]*\)\n)/, `$1${sandboxBlock(Repo)}`);

// ConnCase tests are :db by default; `use ConnCase, db: false` keeps one off the database
const withConnCaseDb = (AppNameCamel: string) => (content: string) =>
  content.includes("DataCase.setup_sandbox")
    ? content
    : content
        .replace(
          /  using do\n    quote do\n/,
          `  using opts do\n    db = Keyword.get(opts, :db, true)\n\n    quote do\n      if unquote(db), do: @moduletag(:db)\n\n`,
        )
        .replace(
          /setup _tags do\n/,
          `setup tags do\n    if tags[:db], do: ${AppNameCamel}.DataCase.setup_sandbox(tags)\n`,
        );

// phx.new's ErrorJSON test renders without a database
const withErrorJsonNoDb = (content: string) =>
  content.replace(/(use \w+\.ConnCase, async: true)\n/, "$1, db: false\n");

// The database's own app lists its repo, so the pending-migrations check reads that app
const withRepoStatus = (OtpApp: string) => (content: string) =>
  content.includes("Phoenix.Ecto.CheckRepoStatus")
    ? content
    : content.replace(
        /(\n(\s*)plug\(?Phoenix\.CodeReloader\)?\n)/,
        `$1$2plug Phoenix.Ecto.CheckRepoStatus, otp_app: :${OtpApp}\n`,
      );

const withPhoenixEcto = (content: string) =>
  content.includes(":phoenix_ecto")
    ? content
    : content.replace(/(defp deps do\s*\n\s*\[)/, `$1\n      {:phoenix_ecto, "~> 4.5"},`);

// Ecto's changeset messages, appended to the web app's gettext errors
// phx.new leaves a blank line before them in errors.po, none in errors.pot
const withEctoErrors =
  (messages: string, gap = "") =>
  (content: string) =>
    content.includes("## From Ecto.")
      ? content
      : `${content.replace(/\s*$/, "\n")}${gap}${messages}`;

const withRepoMetrics = (app: string) => (content: string) =>
  content.includes(`"${app}.repo.query.`)
    ? content
    : content.replace(/\n( *# VM Metrics\n)/, (_, vm) => `\n${repoMetrics(app)}${vm}`);

const withEctoRules = (content: string) =>
  content.includes("<!-- phoenix:ecto-start -->")
    ? content
    : content.replace(
        /(<!-- phoenix:phoenix-end -->)(\r?\n)/,
        (_, end, nl) => `${end}${nl}${nl}${ECTO_AGENTS_RULES.split("\n").join(nl)}${nl}`,
      );

const inject_main_db_extras = ({
  LibDir,
  WebDir,
  UmbrellaDir,
  AppNameSnake,
  AppNameCamel,
  Repo,
  OtpApp,
}: DbAppData) => {
  const web = `${AppNameSnake}_web`,
    gettext = join(WebDir, "priv/gettext"),
    phxNewAgentsMdOrInitAgentsMerged =
      [join(UmbrellaDir, "AGENTS.md"), join(UmbrellaDir, ".agents/AGENTS.md")].find((f) =>
        existsSync(f),
      ) || "",
    webUsesMainDbViaPhoenixEctoAndTestAliasNotAppDep = (content: string) =>
      withTestRepo(Repo)(withPhoenixEcto(content));
  return Promise.all([
    injectIf(
      join(WebDir, "mix.exs"),
      webUsesMainDbViaPhoenixEctoAndTestAliasNotAppDep,
      "inject_db_web_mix",
    ),
    injectIf(join(gettext, "errors.pot"), withEctoErrors(ECTO_ERRORS_POT), "inject_db_gettext"),
    injectIf(
      join(gettext, "en/LC_MESSAGES/errors.po"),
      withEctoErrors(ECTO_ERRORS_PO, "\n"),
      "inject_db_gettext",
    ),
    injectIf(
      join(WebDir, `lib/${web}/telemetry.ex`),
      withRepoMetrics(AppNameSnake),
      "inject_db_telemetry",
    ),
    injectIf(phxNewAgentsMdOrInitAgentsMerged, withEctoRules, "inject_db_agents_rules"),
    injectIf(join(LibDir, "test/test_helper.exs"), withSandbox(Repo), "inject_db_sandbox"),
    injectIf(join(WebDir, "test/test_helper.exs"), withSandbox(Repo), "inject_db_sandbox"),
    injectIf(
      join(WebDir, "test/support/conn_case.ex"),
      withConnCaseDb(AppNameCamel),
      "inject_db_conn_case",
    ),
    injectIf(
      join(WebDir, `test/${web}/controllers/error_json_test.exs`),
      withErrorJsonNoDb,
      "inject_db_error_json_test",
    ),
    injectIf(
      join(WebDir, `lib/${web}/endpoint.ex`),
      withRepoStatus(OtpApp),
      "inject_db_repo_status",
    ),
  ]).then((files) => files.flat());
};

export {
  inject_db_to_umbrella_mix,
  inject_db_dep,
  inject_db_config_root,
  inject_db_component,
  inject_db_env_configs,
  inject_db_connections,
  inject_db_runtime_config,
  inject_main_db_extras,
};
