/**
 * Names for a database app (OTP app, module, repo, component) and the AppData for one, plus the main database's migration dir flag.
 *
 * @module utils/db_names
 * @example
 * ```ts
 * import { dbAppData } from "@/utils/db_names";
 * const eventsDb = dbAppData(appData, "events", ["time_series"]);
 * ```
 */
import { existsSync, readFileSync } from "fs";
import { join } from "@/utils/path";
import type { AppData } from "@/readers/get_app_data";

type DbAspect = "time_series" | "vector";

type DbNames = {
  /** auth, or the app name for the main database
   */
  Name: string;
  Main: boolean;
  /** my_app_auth_db
   */
  OtpApp: string;
  /** MyAppAuthDb
   */
  OtpAppCamel: string;
  /** auth_db, as declared in config :imm_release_manager, components:
   */
  Component: string;
  /** MyApp.AuthRepo; MyApp.Repo for the main database
   */
  Repo: string;
  /** auth_repo.ex
   */
  RepoFile: string;
  /** AUTH: its settings are AUTH_DATABASE_<OPTION>, overriding the shared DATABASE_<OPTION>; MY_APP for the main database
   */
  EnvPrefix: string;
  /** AUTH_DATABASE_URL; MY_APP_DATABASE_URL for the main database
   */
  UrlEnv: string;
  /** <umbrella>/apps/my_app_auth_db
   */
  DbDir: string;
  /** priv/auth_repo: Ecto's default for the repo, so it needs no priv: config
   */
  PrivDir: string;
  Aspects: DbAspect[];
};

type DbAppData = AppData & DbNames;

const DB_ASPECTS: DbAspect[] = ["time_series", "vector"];

const camel = (snake: string) => snake.replace(/(^|_)([a-z0-9])/g, (_, __, c) => c.toUpperCase());

/** add_db auth -> my_app_auth_db holding MyApp.AuthRepo; add_db my_app (or main) -> my_app_db holding MyApp.Repo */
const dbNames = (
  { AppNameSnake, AppNameCamel, AppDir }: AppData,
  name: string,
  aspects: DbAspect[] = [],
): DbNames => {
  const Name = name.replace(/_db$/, ""),
    Main = Name === AppNameSnake || Name === "main",
    OtpApp = Main ? `${AppNameSnake}_db` : `${AppNameSnake}_${Name}_db`,
    prefix = Main ? "" : `${Name}_`;
  return {
    Name: Main ? AppNameSnake : Name,
    Main,
    OtpApp,
    OtpAppCamel: camel(OtpApp),
    Component: Main ? "db" : `${Name}_db`,
    Repo: `${AppNameCamel}.${Main ? "" : camel(Name)}Repo`,
    RepoFile: `${prefix}repo.ex`,
    EnvPrefix: (Main ? AppNameSnake : Name).toUpperCase(),
    UrlEnv: `${(Main ? AppNameSnake : Name).toUpperCase()}_DATABASE_URL`,
    DbDir: join(AppDir, OtpApp),
    PrivDir: `priv/${prefix}repo`,
    Aspects: aspects,
  };
};

const dbAppData = (appData: AppData, name: string, aspects: DbAspect[] = []): DbAppData => ({
  ...appData,
  ...dbNames(appData, name, aspects),
});

/** Entities go to the main database's migrations once it is its own app (add_db); older projects keep the core app's */
const mainMigrationDirFlag = (appData: AppData) => {
  const { DbDir } = dbNames(appData, appData.AppNameSnake);
  return existsSync(DbDir)
    ? ` --migration-dir ../${appData.AppNameSnake}_db/priv/repo/migrations`
    : "";
};

/** The same folder as a path from the umbrella, for files written without phx generators */
const mainMigrationDir = (appData: AppData) => {
  const { DbDir } = dbNames(appData, appData.AppNameSnake);
  return existsSync(DbDir)
    ? join(DbDir, "priv/repo/migrations")
    : join(appData.LibDir, "priv/repo/migrations");
};

/** The main repo: in the main database's app, or the core app's in older projects */
const mainRepoFile = (appData: AppData) => {
  const { AppNameSnake, LibDir } = appData,
    { DbDir } = dbNames(appData, AppNameSnake);
  return join(existsSync(DbDir) ? DbDir : LibDir, `lib/${AppNameSnake}/repo.ex`);
};

/** True once the first tenant entity has limited the main repo's queries to an account */
const hasTenantRepo = (appData: AppData) => {
  const file = mainRepoFile(appData);
  return existsSync(file) && readFileSync(file, "utf8").includes("def put_account_id");
};

export {
  mainRepoFile,
  hasTenantRepo,
  dbNames,
  dbAppData,
  mainMigrationDirFlag,
  mainMigrationDir,
  DB_ASPECTS,
};
export type { DbNames, DbAppData, DbAspect };
