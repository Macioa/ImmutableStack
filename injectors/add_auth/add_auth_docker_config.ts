/**
 * Adds the auth endpoint to the docker env config; its database config comes from add_db.
 *
 * @module injectors/add_auth/add_auth_docker_config
 * @example
 * ```ts
 * import { add_auth_docker_config } from "@/injectors/add_auth/add_auth_docker_config";
 * add_auth_docker_config(apiAppData);
 * ```
 */
import { envConfigFile } from "@/utils/config_paths";
import crypto from "crypto";
import { inject_file, Injection, InjectType } from "..";
import { ApiAppData } from "@/generators/add_api";

/** The auth endpoint in the docker env; its database config comes from add_db auth */
const add_auth_docker_config = async ({ UmbrellaDir, AppNameSnake, ApiNameCamel }: ApiAppData) => {
  const file = envConfigFile(UmbrellaDir, "docker"),
    key = `config :${AppNameSnake}_auth, ${ApiNameCamel}.Endpoint,`,
    injections: Injection[] = [
      [
        InjectType.REPLACE,
        /[\s\S]*/,
        (content: string) =>
          content.includes(key)
            ? content
            : `${content.trimEnd()}

${key}
  http: [ip: {0, 0, 0, 0}, port: 4001],
  check_origin: false,
  debug_errors: true,
  secret_key_base: "${crypto.randomBytes(32).toString("hex")}"
`,
      ],
    ];

  return inject_file({ file, injections }, "add_auth_docker_config");
};

export { add_auth_docker_config };
