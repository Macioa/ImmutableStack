import { existsSync, readFileSync } from "fs";
import { join } from "@/utils/path";
import { AppData } from "@/readers/get_app_data";
import type { DbAspect } from "@/utils/db_names";
import { closing } from "@/injectors/release/inject_components_config";

// db: a Postgres instance; ui: a Node SSR release; elixir: a mix release (web, api, auth, queue, worker);
// mobile: a React Native app compiled for Android or iOS, never by mix and never in compose
type ComponentKind = "db" | "ui" | "elixir" | "mobile";

type Component = {
  name: string; // the key in config :imm_release_manager, components: (web, auth_db, admin)
  app: string; // its umbrella app (my_app_web, my_app_auth_db)
  kind: ComponentKind;
  aspects: DbAspect[];
};

// web: :my_app_web, auth_db: {:my_app_auth_db, db: [:vector]}, or mobile: {:my_app_mobile, mobile: [:android, :ios]}
const ENTRY =
  /(\w+):\s*(?::(\w+)|\{:(\w+),\s*db:\s*\[([^\]]*)\]\s*\}|\{:(\w+),\s*mobile:\s*\[[^\]]*\]\s*\})/g;

// The list may be on one line or, once formatted, on many: it ends at its own closing bracket
const componentsList = (config: string) => {
  const start = config.indexOf("components:", config.indexOf("config :imm_release_manager"));
  const open = config.indexOf("[", start);
  return start < 0 || open < 0 ? "" : config.slice(open, closing(config, open) + 1);
};

const aspectsOf = (list: string = "") =>
  list
    .split(",")
    .map((a) => a.trim().replace(/^:/, ""))
    .filter(Boolean) as DbAspect[];

// A UI app is a Vite project: its package.json holds the app, mix.exs only wraps the release
const isUi = (AppDir: string, app: string) =>
  ["vite.config.ts", "vite.config.js", "vite.config.mts"].some((file) =>
    existsSync(join(AppDir, app, file)),
  );

const toComponent =
  (AppDir: string) =>
  ([, name, app, dbApp, aspects, mobileApp]: RegExpMatchArray): Component => {
    if (mobileApp) return { name, app: mobileApp, kind: "mobile", aspects: [] };
    if (dbApp) return { name, app: dbApp, kind: "db", aspects: aspectsOf(aspects) };
    return { name, app, kind: isUi(AppDir, app) ? "ui" : "elixir", aspects: [] };
  };

// Every component the project declares, in declaration order
const get_components = ({ UmbrellaDir, AppDir }: AppData): Component[] => {
  const file = join(UmbrellaDir, "config/config.exs");
  const config = existsSync(file) ? readFileSync(file, "utf8") : "";
  return [...componentsList(config).matchAll(ENTRY)].map(toComponent(AppDir));
};

export { get_components };
export type { Component, ComponentKind };
