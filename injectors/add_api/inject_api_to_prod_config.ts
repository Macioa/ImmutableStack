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
import { inject_file, Injection, InjectType } from "../index";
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
    injections: Injection[] = [
      [
        InjectType.REPLACE,
        /[\s\S]*/,
        (content: string) =>
          content.includes(marker)
            ? content
            : `${content.trimEnd()}

# ${ApiNameSnake} endpoint (immutable -add_api): HTTPS only, with HSTS, and Secure session cookies
${marker} [
    rewrite_on: [:x_forwarded_proto],
    exclude: [hosts: ["localhost", "127.0.0.1"]]
  ]

config :${apiAppName}, :secure_cookies, true
`,
      ],
    ];

  return inject_file(
    { file: envConfigFile(UmbrellaDir, "prod"), injections },
    "inject_api_to_prod_config",
  );
};

export { inject_api_to_prod_config };
