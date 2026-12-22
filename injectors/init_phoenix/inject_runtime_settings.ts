/**
 * Loads <App>.Settings at the top of config/runtime.exs, before anything reads a setting, and has everything phx.new put there read it instead of the OS env.
 *
 * @module injectors/init_phoenix/inject_runtime_settings
 * @example
 * ```ts
 * import { inject_runtime_settings } from "@/injectors/init_phoenix/inject_runtime_settings";
 * await inject_runtime_settings(appData);
 * ```
 */
import { join } from "@/utils/path";
import { AppData } from "@/readers/get_app_data";
import { rewrite_file } from "../shared/whole_file";

const loader = (camel: string) => `
# Settings: Infisical, env vars and local files, loaded once into memory before any app starts.
# ${camel}.Settings says which of them each APP_ENV uses. Read one with ${camel}.Settings.get("ANY_NAME").
${camel}.Settings.load!(config_env: config_env(), config_dir: __DIR__)
`;

const with_settings = (camel: string) => (content: string) =>
  content.includes(`${camel}.Settings.load!(`)
    ? content
    : content
        .replaceAll("System.get_env(", `${camel}.Settings.get(`)
        .replace(/import Config\n/, (line) => `${line}${loader(camel)}`);

const inject_runtime_settings = ({ UmbrellaDir, AppNameCamel }: AppData) =>
  rewrite_file(
    join(UmbrellaDir, "config", "runtime.exs"),
    with_settings(AppNameCamel),
    "inject_runtime_settings",
  );

export { inject_runtime_settings };
