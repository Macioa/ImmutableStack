/**
 * Adds the Phoenix, Ecto, Scrivener, RemoteIp and database dependencies to the core app's mix.exs and CORSPlug, OpenApiSpex (Swagger UI) and LiveView (pinned) to the web app, PhoenixSpec (spec generation, build only) to the core app's mix.exs, and pins dns_cluster and phoenix_live_dashboard.
 *
 * @module injectors/init_phoenix/inject_phoenix_deps
 * @example
 * ```ts
 * import { inject_phoenix_deps } from "@/injectors/init_phoenix/inject_phoenix_deps";
 * await inject_phoenix_deps(appData, "web");
 * ```
 */
import path from "path";
import { inject_file, Injection, InjectType as T } from "../index";
import { AppData } from "../../readers/get_app_data";
import { web_dir } from "../shared/app_dirs";
import { db } from "../../utils/database";
import { immLibDep } from "../../utils/imm_libs";

const inject_web_app_deps = async ({ AppDir, AppNameSnake }: AppData, webName: string = "web") => {
  const WebDir = web_dir({ AppNameSnake, AppDir }, webName),
    file = path.join(WebDir, "mix.exs"),
    injections: Injection[] = [
      [
        T.AFTER,
        /defp\sdeps\sdo\s*\n{0,5}\s*\[/,
        `\n      {:cors_plug, "~> 3.0"},\n      {:open_api_spex, "~> 3.22"},\n      {:phoenix_live_view, "1.2.15"},\n`,
      ],
      [T.REPLACE, /\{:phoenix_live_dashboard, "[^"]*"\}/, `{:phoenix_live_dashboard, "~> 0.9.1"}`],
    ];

  return inject_file({ file, injections }, "inject_web_app_deps");
};

const inject_umbrella_deps = async ({ UmbrellaDir }: AppData) => {
  const file = path.join(UmbrellaDir, "mix.exs"),
    injections: Injection[] = [];

  return inject_file({ file, injections }, "inject_app_deps");
};

const inject_app_deps = async ({ LibDir, Database }: AppData) => {
  const { deps, ectoSql } = db(Database),
    file = path.join(LibDir, "mix.exs"),
    injections: Injection[] = [
      [
        T.AFTER,
        /defp\sdeps\sdo\s*\n{0,5}\s*\[/,
        `\n      {:scrivener, "~> 2.7"},
      {:scrivener_ecto, "~> 3.1"},
      {:phoenix, "~> 1.8.17"},
      {:jason, "~> 1.2"},
      {:req, "~> 0.5"},
      {:remote_ip, "~> 1.3"},
      {:phoenix_pubsub, "~> 2.4"},
      {:ecto_sql, "${ectoSql}"},
      {:postgrex, ">= 0.0.0"},
      ${immLibDep("imm_spec_n_swag")},
      ${immLibDep("imm_asset_stream_ex")},
      {:ex_aws, "~> 2.5"},
      {:ex_aws_s3, "~> 2.5"},
      {:sweet_xml, "~> 0.7"},${deps}
`,
      ],
      [T.REPLACE, /\{:dns_cluster, "[^"]*"\}/, `{:dns_cluster, "~> 0.3.1"}`],
    ];

  return inject_file({ file, injections }, "inject_app_deps");
};

const inject_phoenix_deps = async (appdata: AppData, webName: string = "web") => {
  return Promise.all([
    inject_web_app_deps(appdata, webName),
    inject_app_deps(appdata),
    inject_umbrella_deps(appdata),
  ]);
};

export { inject_phoenix_deps };
