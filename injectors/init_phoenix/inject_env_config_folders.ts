/**
 * Moves each config/<env>.exs to config/<env>/config.exs, makes config.exs import each env's config (never its keys or connections files: <App>.Settings reads those at boot), and generates the keys and connections files.
 *
 * @module injectors/init_phoenix/inject_env_config_folders
 * @example
 * ```ts
 * import { inject_env_config_folders } from "@/injectors/init_phoenix/inject_env_config_folders";
 * await inject_env_config_folders(appData);
 * ```
 */
import { existsSync, mkdirSync, renameSync } from "fs";
import { join } from "@/utils/path";
import { inject_file, InjectType } from "..";
import { AppData } from "@/readers/get_app_data";
import { gen_all_env_keys } from "@/generators/init_configs/gen_keys";
import { gen_all_env_connections } from "@/generators/init_configs/gen_connections";
import { CONFIG_ENVS, ConfigEnv, envConfigDir, envConfigFile } from "@/utils/config_paths";

/** phx.new writes config/<env>.exs; move each to config/<env>/config.exs */
const move_env_config = (UmbrellaDir: string, env: ConfigEnv) => {
  const legacy = join(UmbrellaDir, "config", `${env}.exs`);
  mkdirSync(envConfigDir(UmbrellaDir, env), { recursive: true });
  if (existsSync(legacy)) renameSync(legacy, envConfigFile(UmbrellaDir, env));
  return envConfigFile(UmbrellaDir, env);
};

const import_env_folders = ({ UmbrellaDir, AppNameCamel }: AppData) =>
  inject_file(
    {
      file: join(UmbrellaDir, "config", "config.exs"),
      injections: [
        [
          InjectType.REPLACE,
          /# Import environment specific config\.[^\n]*\n# of this file[^\n]*\nimport_config "#\{config_env\(\)\}\.exs"/,
          `# Import environment specific config. The files in config/<env>/external_service_keys/ and
# config/<env>/connections/ are never imported: ${AppNameCamel}.Settings reads them at boot. This must remain
# at the bottom of this file so it overrides the configuration defined above.
import_config "#{config_env()}/config.exs"`,
        ],
      ],
    },
    "inject_env_config_folders",
  );

const inject_env_config_folders = async (appdata: AppData) => {
  const moved = CONFIG_ENVS.map((env) => move_env_config(appdata.UmbrellaDir, env)),
    imports = await import_env_folders(appdata),
    keys = await gen_all_env_keys(appdata),
    connections = await gen_all_env_connections(appdata);
  return [moved, imports, keys, connections].flat(3);
};

export { inject_env_config_folders };
