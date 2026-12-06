/**
 * Adds the dev CORS config before the endpoint config in config/dev/config.exs.
 *
 * @module injectors/init_phoenix/inject_dev_config
 * @example
 * ```ts
 * import { inject_dev_config } from "@/injectors/init_phoenix/inject_dev_config";
 * await inject_dev_config(appData);
 * ```
 */
import { envConfigFile } from "@/utils/config_paths";
import { inject_file, Injection, InjectType } from "..";
import { AppData } from "../../readers/get_app_data";
import { devCorsConfig } from "../../utils/cors";

const inject_dev_config = async ({ AppNameSnake, UmbrellaDir }: AppData) => {
  const file = envConfigFile(UmbrellaDir, "dev"),
    injections: Injection[] = [
      [
        InjectType.BEFORE,
        /config\s*:\w+\s*,\s*\w+\.\s*Endpoint\s*,/,
        `${devCorsConfig(AppNameSnake)}\n`,
      ],
    ];

  return inject_file({ file, injections }, "inject_dev_config");
};

export { inject_dev_config };
