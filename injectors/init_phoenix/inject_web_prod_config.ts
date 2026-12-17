/**
 * Turns on Secure session cookies for the web app in prod: its endpoint reads :secure_cookies
 * at compile time, and every other env keeps the false default for plain http.
 *
 * @module injectors/init_phoenix/inject_web_prod_config
 * @example
 * ```ts
 * import { inject_web_prod_config } from "@/injectors/init_phoenix/inject_web_prod_config";
 * await inject_web_prod_config(appData);
 * ```
 */
import { append_once } from "../index";
import { AppData } from "../../readers/get_app_data";
import { envConfigFile } from "../../utils/config_paths";

const inject_web_prod_config = async ({ UmbrellaDir, AppNameSnake }: AppData) => {
  const marker = `config :${AppNameSnake}_web, :secure_cookies,`,
    file = envConfigFile(UmbrellaDir, "prod"),
    block = `
# Secure web session cookie (the web endpoint reads it at compile time)
${marker} true
`;

  return append_once(file, marker, block, "inject_web_prod_config");
};

export { inject_web_prod_config };
