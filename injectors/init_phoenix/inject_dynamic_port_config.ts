/**
 * Makes the dev endpoint read its HTTP port from the PORT env var, defaulting to 4000.
 *
 * @module injectors/init_phoenix/inject_dynamic_port_config
 * @example
 * ```ts
 * import { inject_dynamic_port_config } from "@/injectors/init_phoenix/inject_dynamic_port_config";
 * await inject_dynamic_port_config(appData);
 * ```
 */
import { envConfigFile } from "@/utils/config_paths";
import { inject_file, Injection, InjectType as T } from "../index";
import { AppData } from "../../readers/get_app_data";

const inject_dynamic_port_config = async ({
  UmbrellaDir,
  AppNameSnake: _AppNameSnake,
}: AppData) => {
  const file = envConfigFile(UmbrellaDir, "dev"),
    injections: Injection[] = [
      [
        T.REPLACE,
        /http: \[ip: \{0, 0, 0, 0\}, port: 4000\],/,
        `http: [ip: {0, 0, 0, 0}, port: System.get_env("PORT", "4000") |> String.to_integer()],`,
      ],
    ];

  return inject_file({ file, injections }, "inject_dynamic_port_config");
};

export { inject_dynamic_port_config };
