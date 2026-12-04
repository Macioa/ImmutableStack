import { existsSync } from "fs";
import { join } from "@/utils/path";
import { inject_file, Injection, InjectType as T } from "..";
import { envConfigFile } from "@/utils/config_paths";
import { db } from "@/utils/database";
import { DbAppData } from "@/utils/db_names";
import { generateFileOnce } from "@/generators";
import { ECTO_ERRORS_POT, ECTO_ERRORS_PO, ECTO_AGENTS_RULES, repoMetrics } from "./phx_ecto_extras";
import { inject_component_to_config } from "@/injectors/release/inject_components_config";

// Every injection here is a function that returns the content unchanged when its part is
// already there, so add_db can run again over the same project.
const replaceAll = (fn: (content: string) => string): Injection[] => [[T.REPLACE, /[\s\S]*/, fn]];
const injectIf = (file: string, fn: (content: string) => string, caller: string) =>
  existsSync(file) ? inject_file({ file, injections: replaceAll(fn) }, caller) : Promise.resolve([]);

const repoConfigKey = ({ OtpApp, Repo }: DbAppData) => `config :${OtpApp}, ${Repo},`;

// apps: [:my_app, :my_app_web] in the umbrella mix.exs
const inject_db_to_umbrella_mix = ({ UmbrellaDir, OtpApp }: DbAppData) =>
  injectIf(
    join(UmbrellaDir, "mix.exs"),
    (content) =>
      content.replace(/apps:\s*\[([^\]]*)\]/, (all, apps: string) =>
        apps.includes(`:${OtpApp}`) ? all : `apps: [${[...apps.split(",").map((a) => a.trim()).filter(Boolean), `:${OtpApp}`].join(", ")}]`
      ),
    "inject_db_to_umbrella_mix"
  );

// An app that uses the database depends on it, so the database starts first and joins its releases
const inject_db_dep = ({ OtpApp }: DbAppData, appDir: string) =>
  injectIf(
    join(appDir, "mix.exs"),
    (content) =>
      content.includes(`{:${OtpApp}, in_umbrella: true}`)
        ? content
        : content.replace(/(defp deps do\s*\n\s*\[)/, `$1\n      {:${OtpApp}, in_umbrella: true},`),
    "inject_db_dep"
  );

const withEctoRepos = ({ OtpApp, Repo }: DbAppData) => (content: string) =>
  new RegExp(`config :${OtpApp},\\s*ecto_repos:`).test(content)
    ? content
    : content.replace(/(\n# Configures the endpoint|\nconfig :logger)/, `\nconfig :${OtpApp},\n  ecto_repos: [${Repo}]\n$1`);

// The first database with an aspect backs that aspect's adapter (MyApp.TimeSeries, MyApp.Vector)
const ADAPTER_MODULE = { time_series: "TimeSeries", vector: "Vector" };
const withAdapterRepos = ({ Aspects, AppNameSnake, AppNameCamel, Repo }: DbAppData) => (content: string) =>
  Aspects.reduce((acc, aspect) => {
    const key = `config :${AppNameSnake}, ${AppNameCamel}.${ADAPTER_MODULE[aspect]},`;
    return acc.includes(key) ? acc : acc.replace(/(\nconfig :logger)/, `\n# ${aspect} adapter: another store needs only adapter: <module>\n${key} repo: ${Repo}\n$1`);
  }, content);

const inject_db_config_root = (dbData: DbAppData) =>
  injectIf(
    join(dbData.UmbrellaDir, "config/config.exs"),
    (content) => withAdapterRepos(dbData)(withEctoRepos(dbData)(content)),
    "inject_db_config_root"
  );

// components: [..., auth_db: {:my_app_auth_db, db: [:vector]}]
const inject_db_component = (dbData: DbAppData) => {
  const { Component, OtpApp, Aspects } = dbData;
  const value = `{:${OtpApp}, db: [${Aspects.map((a) => `:${a}`).join(", ")}]}`;
  return inject_component_to_config(dbData, { name: Component, app: OtpApp, value });
};

// SQLite tuning (WAL, busy timeout) for added databases, as the auth database had; the main one keeps phx.new's
const tuning = ({ Database, Main }: DbAppData) => (Main ? "" : db(Database).authRepoTuning);

const devBlock = (dbData: DbAppData) => {
  const { connection } = db(dbData.Database);
  const authRepoTuning = tuning(dbData);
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
  const { connection } = db(dbData.Database);
  const authRepoTuning = tuning(dbData);
  const name = `${dbData.OtpApp}_test#{System.get_env("MIX_TEST_PARTITION")}`;
  return `
# ${dbData.Name} database (immutable -add_db). MIX_TEST_PARTITION splits it for partitioned CI runs.
${repoConfigKey(dbData)}
  ${authRepoTuning}${connection(name, `System.get_env("DB_HOST", "localhost")`)}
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

const appendOnce = (dbData: DbAppData, block: string) => (content: string) =>
  content.includes(repoConfigKey(dbData)) ? content : `${content.trimEnd()}\n${block}`;

const inject_db_env_configs = (dbData: DbAppData) =>
  Promise.all([
    injectIf(envConfigFile(dbData.UmbrellaDir, "dev"), appendOnce(dbData, devBlock(dbData)), "inject_db_dev_config"),
    injectIf(envConfigFile(dbData.UmbrellaDir, "test"), appendOnce(dbData, testBlock(dbData)), "inject_db_test_config"),
    injectIf(envConfigFile(dbData.UmbrellaDir, "docker"), appendOnce(dbData, dockerBlock(dbData)), "inject_db_docker_config"),
  ]).then((files) => files.flat());

// Prod reads the URL at boot; a release without the repo (tree shaken out) needs none
const runtimeBlock = ({ OtpApp, Repo, UrlEnv, Name }: DbAppData) => `  # ${Name} database: only releases that hold ${Repo} need ${UrlEnv}
  if Code.ensure_loaded?(${Repo}) do
    config :${OtpApp}, ${Repo},
      # ssl: true,
      url:
        System.get_env("${UrlEnv}") ||
          raise("""
          environment variable ${UrlEnv} is missing.
          For example: ecto://USER:PASS@HOST/DATABASE
          """),
      pool_size: String.to_integer(System.get_env("POOL_SIZE") || "10"),
      socket_options: if(System.get_env("ECTO_IPV6") in ~w(true 1), do: [:inet6], else: [])
  end

`;

const inject_db_runtime_config = (dbData: DbAppData) =>
  injectIf(
    join(dbData.UmbrellaDir, "config/runtime.exs"),
    (content) =>
      content.includes(repoConfigKey(dbData))
        ? content
        : content.replace(/(if config_env\(\) == :prod do\n)/, `$1${runtimeBlock(dbData)}`),
    "inject_db_runtime_config"
  );

// TimescaleDB and pgvector both come with the timescaledb-ha image
const ASPECT_IMAGE = "timescale/timescaledb-ha:pg17";

const withComposeUrl = ({ UrlEnv, OtpApp }: DbAppData) => (content: string) =>
  content.includes(`- ${UrlEnv}=`)
    ? content
    : content.replace(/(\n(\s*)- DATABASE_URL=[^\n]*\n|\n(\s*)- NODE_ENV=[^\n]*\n)/, (line, _a, indent1, indent2) =>
        `${line}${indent1 || indent2}- ${UrlEnv}=ecto://postgres:postgres@db:5432/${OtpApp}\n`
      );

const withInitDb = ({ Main }: DbAppData) => (content: string) =>
  Main || content.includes("./initdb:/docker-entrypoint-initdb.d")
    ? content
    : content.replace(/(\n(\s*)- \.\/pgdata:\/var\/lib\/postgresql\/data\n)/, "$1$2- ./initdb:/docker-entrypoint-initdb.d\n");

const withAspectImage = ({ Aspects }: DbAppData) => (content: string) =>
  !Aspects.length || content.includes(ASPECT_IMAGE)
    ? content
    : content.replace(/image: postgres:[^\n]+\n(\s*)/, (_all, indent) => `image: ${ASPECT_IMAGE}\n${indent}`).replace(
        /(\n(\s*)- POSTGRES_PASSWORD=[^\n]*\n)/,
        "$1$2- PGDATA=/var/lib/postgresql/data\n"
      );

const inject_db_docker_compose = (dbData: DbAppData) =>
  Promise.all([
    injectIf(
      join(dbData.UmbrellaDir, "docker/compose.yaml"),
      (content) => withAspectImage(dbData)(withInitDb(dbData)(withComposeUrl(dbData)(content))),
      "inject_db_docker_compose"
    ),
    dbData.Main
      ? Promise.resolve([])
      : generateFileOnce(
          { dir: join(dbData.UmbrellaDir, "docker/initdb"), filename: `${dbData.OtpApp}.sql`, content: `CREATE DATABASE ${dbData.OtpApp} OWNER postgres;\n` },
          "inject_db_docker_initdb"
        ),
  ]).then((files) => files.flat());

// The main database also brings what phx.new adds with Ecto: sandboxed tests and the repo check
const sandboxLine = (Repo: string) => `Ecto.Adapters.SQL.Sandbox.mode(${Repo}, :manual)`;
const withSandbox = (Repo: string) => (content: string) =>
  content.includes(sandboxLine(Repo)) ? content : content.replace(/(ExUnit\.start\([^\n]*\)\n)/, `$1${sandboxLine(Repo)}\n`);

const withConnCaseSandbox = (AppNameCamel: string) => (content: string) =>
  content.includes("DataCase.setup_sandbox")
    ? content
    : content.replace(/setup _tags do\n/, `setup tags do\n    ${AppNameCamel}.DataCase.setup_sandbox(tags)\n`);

const withRepoStatus = (web: string) => (content: string) =>
  content.includes("Phoenix.Ecto.CheckRepoStatus")
    ? content
    : content.replace(/(\n(\s*)plug\(?Phoenix\.CodeReloader\)?\n)/, `$1$2plug Phoenix.Ecto.CheckRepoStatus, otp_app: :${web}\n`);

const withWebEctoRepos = (web: string, Repo: string) => (content: string) =>
  new RegExp(`config :${web},\\s*ecto_repos:`).test(content)
    ? content
    : content.replace(new RegExp(`config :${web},\\n`), `config :${web},\n  ecto_repos: [${Repo}],\n`);

const withPhoenixEcto = (content: string) =>
  content.includes(":phoenix_ecto") ? content : content.replace(/(defp deps do\s*\n\s*\[)/, `$1\n      {:phoenix_ecto, "~> 4.5"},`);

// The core and web apps' test alias migrates the main database first, as phx.new's does
const TEST_ALIAS = `test: ["ecto.create --quiet", "ecto.migrate --quiet", "test"]`;
const withTestAlias = (content: string) =>
  content.includes("ecto.migrate --quiet") ? content : content.replace(/(\n(\s*)setup: \["deps\.get"[^\]]*\])/, `$1,\n$2${TEST_ALIAS}`);

// Ecto's changeset messages, appended to the web app's gettext errors
// phx.new leaves a blank line before them in errors.po, none in errors.pot
const withEctoErrors = (messages: string, gap = "") => (content: string) =>
  content.includes("## From Ecto.") ? content : `${content.replace(/\s*$/, "\n")}${gap}${messages}`;

const withRepoMetrics = (app: string) => (content: string) =>
  content.includes(`"${app}.repo.query.`) ? content : content.replace(/\n( *# VM Metrics\n)/, (_, vm) => `\n${repoMetrics(app)}${vm}`);

const withEctoRules = (content: string) =>
  content.includes("<!-- phoenix:ecto-start -->")
    ? content
    : content.replace(/(<!-- phoenix:phoenix-end -->)(\r?\n)/, (_, end, nl) => `${end}${nl}${nl}${ECTO_AGENTS_RULES.split("\n").join(nl)}${nl}`);

const withCoreEctoRepos = (app: string, Repo: string) => (content: string) =>
  new RegExp(`config :${app},\\s*ecto_repos:`).test(content)
    ? content
    : content.replace(new RegExp(`\\n(config :${app}_web,\\n)`), `\n# Configure Mix tasks and generators\nconfig :${app},\n  ecto_repos: [${Repo}]\n\n$1`);

const inject_main_db_extras = ({ LibDir, WebDir, UmbrellaDir, AppNameSnake, AppNameCamel, Repo }: DbAppData) => {
  const web = `${AppNameSnake}_web`;
  const gettext = join(WebDir, "priv/gettext");
  // phx.new's AGENTS.md, until init_agents merges it into .agents/AGENTS.md
  const agents = [join(UmbrellaDir, "AGENTS.md"), join(UmbrellaDir, ".agents/AGENTS.md")].find((f) => existsSync(f)) || "";
  return Promise.all([
    injectIf(join(LibDir, "mix.exs"), withTestAlias, "inject_db_test_alias"),
    injectIf(join(WebDir, "mix.exs"), withTestAlias, "inject_db_test_alias"),
    injectIf(join(gettext, "errors.pot"), withEctoErrors(ECTO_ERRORS_POT), "inject_db_gettext"),
    injectIf(join(gettext, "en/LC_MESSAGES/errors.po"), withEctoErrors(ECTO_ERRORS_PO, "\n"), "inject_db_gettext"),
    injectIf(join(WebDir, `lib/${web}/telemetry.ex`), withRepoMetrics(AppNameSnake), "inject_db_telemetry"),
    injectIf(agents, withEctoRules, "inject_db_agents_rules"),
    injectIf(join(UmbrellaDir, "config/config.exs"), withCoreEctoRepos(AppNameSnake, Repo), "inject_db_core_ecto_repos"),
    injectIf(join(LibDir, "test/test_helper.exs"), withSandbox(Repo), "inject_db_sandbox"),
    injectIf(join(WebDir, "test/test_helper.exs"), withSandbox(Repo), "inject_db_sandbox"),
    injectIf(join(WebDir, "test/support/conn_case.ex"), withConnCaseSandbox(AppNameCamel), "inject_db_conn_case"),
    injectIf(join(WebDir, `lib/${web}/endpoint.ex`), withRepoStatus(web), "inject_db_repo_status"),
    injectIf(join(WebDir, "mix.exs"), withPhoenixEcto, "inject_db_phoenix_ecto"),
    injectIf(join(UmbrellaDir, "config/config.exs"), withWebEctoRepos(web, Repo), "inject_db_web_ecto_repos"),
  ]).then((files) => files.flat());
};

export {
  inject_db_to_umbrella_mix,
  inject_db_dep,
  inject_db_config_root,
  inject_db_component,
  inject_db_env_configs,
  inject_db_runtime_config,
  inject_db_docker_compose,
  inject_main_db_extras,
};
