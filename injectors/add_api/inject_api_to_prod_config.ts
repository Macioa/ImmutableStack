/**
 * Makes the API app HTTPS-only in prod: force_ssl (redirect and HSTS) on its endpoint and Secure
 * session cookies (the endpoint reads :secure_cookies at compile time).
 *
 * @module injectors/add_api/inject_api_to_prod_config
 * @example
 * ```ts
 * import { inject_api_to_prod_config } from "@/injectors/add_api/inject_api_to_prod_config";
 * await inject_api_to_prod_config(apiAppData);
 * ```
 */
import { append_once } from "../index";
import { ApiAppData } from "../../generators/add_api";
import { envConfigFile } from "../../utils/config_paths";

const inject_api_to_prod_config = async ({
  UmbrellaDir,
  AppNameSnake,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) => {
  const apiAppName = `${AppNameSnake}_${ApiNameSnake}`,
    marker = `config :${apiAppName}, ${ApiNameCamel}.Endpoint,\n  force_ssl:`,
    file = envConfigFile(UmbrellaDir, "prod"),
    block = `
${marker} [
    rewrite_on: [:x_forwarded_proto],
    exclude: [hosts: ["localhost", "127.0.0.1"]]
  ]

config :${apiAppName}, :secure_cookies, true
`;

  return append_once(file, marker, block, "inject_api_to_prod_config");
};

export { inject_api_to_prod_config };
