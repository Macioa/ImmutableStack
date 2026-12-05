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
