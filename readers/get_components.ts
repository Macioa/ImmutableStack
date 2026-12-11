/**
 * Lists the project's release components (db, ui, elixir, mobile) from config :imm_release_manager, components:, with their kinds and database aspects.
 *
 * @module readers/get_components
 * @example
 * ```ts
 * import { get_components } from "@/readers/get_components";
 * const components = get_components(appData);
 * ```
 */
import { existsSync, readFileSync } from "fs";
import { join } from "@/utils/path";
import { AppData, isViteProject } from "@/readers/get_app_data";
import type { DbAspect } from "@/utils/db_names";
import { closing } from "@/injectors/release/inject_components_config";

/**
 * db: a Postgres instance; ui: a Node SSR release; elixir: a mix release (web, api, auth, queue, worker);
 * mobile: a React Native app compiled for Android or iOS, never by mix and never in compose
 */
type ComponentKind = "db" | "ui" | "elixir" | "mobile";

type Component = {
  /** the key in config :imm_release_manager, components: (web, auth_db, admin) */
  name: string;
  /** its umbrella app (my_app_web, my_app_auth_db) */
  app: string;
  kind: ComponentKind;
  aspects: DbAspect[];
};

/** web: :my_app_web, auth_db: {:my_app_auth_db, db: [:vector]}, or mobile: {:my_app_mobile, mobile: [:android, :ios]} */
const ENTRY =
  /(\w+):\s*(?::(\w+)|\{:(\w+),\s*db:\s*\[([^\]]*)\]\s*\}|\{:(\w+),\s*mobile:\s*\[[^\]]*\]\s*\})/g;

/** The list may be on one line or, once formatted, on many: it ends at its own closing bracket */
const componentsList = (config: string) => {
  const start = config.indexOf("components:", config.indexOf("config :imm_release_manager")),
    open = config.indexOf("[", start);
  return start < 0 || open < 0 ? "" : config.slice(open, closing(config, open) + 1);
};

const aspectsOf = (list: string = "") =>
  list
    .split(",")
    .map((a) => a.trim().replace(/^:/, ""))
    .filter(Boolean) as DbAspect[];

/**
 * A UI app is a Vite project, checked on disk because init and add_ui create it after AppData is
 * read: its package.json holds the app, mix.exs only wraps the release
 */
const isUi = ({ AppDir }: AppData, app: string) => isViteProject(join(AppDir, app));

const toComponent =
  (appData: AppData) =>
  ([, name, app, dbApp, aspects, mobileApp]: RegExpMatchArray): Component => {
    if (mobileApp) return { name, app: mobileApp, kind: "mobile", aspects: [] };
    if (dbApp) return { name, app: dbApp, kind: "db", aspects: aspectsOf(aspects) };
    return { name, app, kind: isUi(appData, app) ? "ui" : "elixir", aspects: [] };
  };

/** Every component the project declares, in declaration order */
const get_components = (appData: AppData): Component[] => {
  const { UmbrellaDir } = appData,
    file = join(UmbrellaDir, "config/config.exs"),
    config = existsSync(file) ? readFileSync(file, "utf8") : "";
  return [...componentsList(config).matchAll(ENTRY)].map(toComponent(appData));
};

export { get_components };
export type { Component, ComponentKind };
