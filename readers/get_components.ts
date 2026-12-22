/**
 * Lists the project's release components (db, ui, elixir, mobile) from config :imm_release_manager, components:, with their kinds, database aspects and endpoint ports.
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
import { closingBracket } from "@/utils/brackets";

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
  /** the port its endpoint listens on unless a setting changes it; none without an endpoint */
  port?: number;
};

/** web: :my_app_web, auth_db: {:my_app_auth_db, db: [:vector]}, or mobile: {:my_app_mobile, mobile: [:android, :ios]} */
const ENTRY =
  /(\w+):\s*(?::(\w+)|\{:(\w+),\s*db:\s*\[([^\]]*)\]\s*\}|\{:(\w+),\s*mobile:\s*\[[^\]]*\]\s*\})/g;

/** The list may be on one line or, once formatted, on many: it ends at its own closing bracket */
const componentsList = (config: string) => {
  const start = config.indexOf("components:", config.indexOf("config :imm_release_manager")),
    open = config.indexOf("[", start);
  return start < 0 || open < 0 ? "" : config.slice(open, closingBracket(config, open) + 1);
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

/** config :my_app_auth, AuthWeb.Endpoint, http: [port: String.to_integer(...get("AUTH_PORT", "4001"))] */
const endpointPort = (runtime: string, app: string) => {
  const [, port] =
    runtime.match(
      new RegExp(
        `config :${app}, [\\w.]+,\\s*http: \\[port: String\\.to_integer\\([^"]*"\\w+", "(\\d+)"\\)`,
      ),
    ) || [];
  return port ? { port: Number(port) } : {};
};

const toComponent =
  (appData: AppData, runtime: string) =>
  ([, name, app, dbApp, aspects, mobileApp]: RegExpMatchArray): Component => {
    if (mobileApp) return { name, app: mobileApp, kind: "mobile", aspects: [] };
    if (dbApp) return { name, app: dbApp, kind: "db", aspects: aspectsOf(aspects) };
    return isUi(appData, app)
      ? { name, app, kind: "ui", aspects: [] }
      : { name, app, kind: "elixir", aspects: [], ...endpointPort(runtime, app) };
  };

const readConfig = (file: string) => (existsSync(file) ? readFileSync(file, "utf8") : "");

/** Every component the project declares, in declaration order */
const get_components = (appData: AppData): Component[] => {
  const [config, runtime] = ["config.exs", "runtime.exs"].map((file) =>
    readConfig(join(appData.UmbrellaDir, "config", file)),
  );
  return [...componentsList(config).matchAll(ENTRY)].map(toComponent(appData, runtime));
};

export { get_components };
export type { Component, ComponentKind };
