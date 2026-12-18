/**
 * Resolves where a genfile's code goes: the web API (`api`, default "web"), the database (`db`,
 * default the main one) and the UIs whose stores get the reducer (`ui`, default every UI and mobile app).
 * The named API and database must exist; tags and UIs are not checked against anything else.
 *
 * @module readers/genfile/gen_target
 * @example
 * ```ts
 * import { genTarget } from "@/readers/genfile/gen_target";
 * const target = genTarget(appData, { api: "billing", db: "metrics", ui: ["admin"] });
 * ```
 */
import { existsSync, readFileSync } from "fs";
import path from "path";
import { join } from "@/utils/path";
import { dbNames, DbNames, mainMigrationDir } from "@/utils/db_names";
import type { AppData } from "@/readers/get_app_data";

type GenTargetOptions = { api?: string; db?: string; ui?: string[] | string; ui_path?: string };

type GenTarget = {
  /** web, or an add_api name
   */
  Api: string;
  /** apps/my_app_web or apps/my_app_billing
   */
  WebDir: string;
  /** my_app_web or my_app_billing: the folder under lib/
   */
  WebLib: string;
  /** MyAppWeb or BillingWeb
   */
  WebModule: string;
  /** the web app's `generators:` config, the options phx.gen.schema reads
   */
  SchemaOptions: { binaryId: boolean; timestampType: string };
  Db: DbNames;
  /** the db's migrations folder: apps/<db>/priv/<repo>/migrations
   */
  MigrationDir: string;
  /** the UI and mobile app dirs whose store gets the reducer
   */
  StoreDirs: string[];
};

const camel = (snake: string) => snake.replace(/(^|_)([a-z0-9])/g, (_, __, c) => c.toUpperCase());

const missing = (kind: string, name: string, dir: string) => {
  throw new Error(`genfile ${kind}: "${name}" not found (${dir}). Add it first or fix the name.`);
};

/** The web app's `config :<web>, generators: [...]`: binary ids and the timestamp type */
const schemaOptions = (UmbrellaDir: string, WebLib: string) => {
  const file = join(UmbrellaDir, "config/config.exs"),
    config = existsSync(file) ? readFileSync(file, "utf8") : "",
    generators =
      config.match(new RegExp(`config :${WebLib},\\s*generators: \\[([^\\]]*)\\]`))?.[1] || "";
  return {
    binaryId: /binary_id:\s*true/.test(generators),
    timestampType: generators.match(/timestamp_type:\s*:(\w+)/)?.[1] || "naive_datetime",
  };
};

/** "web" is the main web app (MyAppWeb); any other name is an add_api app (<Name>Web) */
const apiTarget = ({ AppDir, AppNameSnake, AppNameCamel, UmbrellaDir }: AppData, api: string) => {
  const WebLib = `${AppNameSnake}_${api}`,
    WebDir = join(AppDir, WebLib);
  if (!existsSync(WebDir)) missing("api", api, WebDir);
  return {
    Api: api,
    WebDir,
    WebLib,
    WebModule: api === "web" ? `${AppNameCamel}Web` : `${camel(api)}Web`,
    SchemaOptions: schemaOptions(UmbrellaDir, WebLib),
  };
};

/** The main database keeps the existing flag; an add_db database names its repo and migrations */
const dbTarget = (appData: AppData, db: string) => {
  const Db = dbNames(appData, db),
    _exists = !Db.Main && !existsSync(Db.DbDir) && missing("db", db, Db.DbDir);
  return {
    Db,
    MigrationDir: Db.Main ? mainMigrationDir(appData) : join(Db.DbDir, Db.PrivDir, "migrations"),
  };
};

/** A UI by its add_ui / add_mobile name (admin), its folder name (my_app_admin_ui) or a legacy ui_path */
const uiDir = ({ AppNameSnake, UiDirs, MobileDirs }: AppData, name: string) => {
  const all = [...UiDirs, ...MobileDirs],
    candidates = [
      name,
      `${AppNameSnake}_${name}`,
      `${AppNameSnake}_${name}_ui`,
      `${AppNameSnake}_${name}_mobile`,
    ],
    found = all.find(
      (dir) => candidates.includes(path.basename(dir)) || path.resolve(dir) === path.resolve(name),
    );
  return found || missing("ui", name, all.map((dir) => path.basename(dir)).join(", "));
};

const storeTargets = (appData: AppData, { ui, ui_path }: GenTargetOptions) => {
  const names = [ui || []].flat().concat(ui_path ? [ui_path] : []);
  return names.length
    ? names.map((name) => uiDir(appData, name) as string)
    : [...appData.UiDirs, ...appData.MobileDirs];
};

const genTarget = (appData: AppData, options: GenTargetOptions = {}): GenTarget => ({
  ...apiTarget(appData, options.api || "web"),
  ...dbTarget(appData, options.db || appData.AppNameSnake),
  StoreDirs: storeTargets(appData, options),
});

export { apiTarget, genTarget };
export type { GenTarget, GenTargetOptions };
