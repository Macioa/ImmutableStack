/**
 * Adds a dev-only pnpm watcher that runs the UI's Vite dev server to the endpoint in config/config.exs.
 *
 * @module injectors/init_phoenix/inject_vite_watcher_to_config
 * @example
 * ```ts
 * import { inject_vite_watcher_to_config } from "@/injectors/init_phoenix/inject_vite_watcher_to_config";
 * await inject_vite_watcher_to_config("my_app", "MyApp", umbrellaDir);
 * ```
 */
import path from "path";
import { inject_file, Injection, InjectType } from "../index";

const inject_vite_watcher_to_config = async (
  AppName: string,
  AppNameCamel: string,
  umbrellaDir: string,
) => {
  const file = path.join(umbrellaDir, `config/config.exs`),
    injections: Injection[] = [
      [
        InjectType.BEFORE,
        /\# Import environment specific config\. This must remain at the bottom[\s\n]+\# of this file so it overrides the configuration defined above\.[\s\n]+import_config \"\#\{config_env\(\)\}\.exs\"/,
        `
if Mix.env() == :dev do
  config :${AppName}_web, ${AppNameCamel}Web.Endpoint,
    watchers: [
      pnpm: [
        "run",
        "dev",
        cd: Path.expand("../apps/${AppName}_ui", __DIR__)
      ]
    ]
  end\n\n
`,
      ],
    ];

  return inject_file({ file, injections }, "inject_vite_watcher_to_config");
};

export { inject_vite_watcher_to_config };
