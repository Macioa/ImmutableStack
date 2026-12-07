/**
 * Adds the Swagger flags to every env config, once per file: auto_swagger (a release writes each
 * app's OpenAPI spec) and serve_swagger (each app serves Swagger UI at /swaggerui), both on.
 *
 * @module injectors/init_phoenix/inject_swagger_config
 * @example
 * ```ts
 * import { inject_swagger_config } from "@/injectors/init_phoenix/inject_swagger_config";
 * await inject_swagger_config(appData);
 * ```
 */
import { inject_once, InjectType } from "..";
import { AppData } from "@/readers/get_app_data";
import { CONFIG_ENVS, envConfigFile } from "@/utils/config_paths";

const MARKER = "auto_swagger:";

const swaggerConfig = (AppNameSnake: string) => `
# Swagger: a release writes each app's OpenAPI spec (auto_swagger), and each app serves
# Swagger UI at /swaggerui (serve_swagger)
config :${AppNameSnake}, :swagger,
  auto_swagger: true,
  serve_swagger: true
`;

const inject_swagger_config = ({ UmbrellaDir, AppNameSnake }: AppData) =>
  Promise.all(
    CONFIG_ENVS.map((env) =>
      inject_once(
        envConfigFile(UmbrellaDir, env),
        MARKER,
        [
          [
            InjectType.REPLACE,
            /[\s\S]*/,
            (content: string) => `${content.trimEnd()}\n${swaggerConfig(AppNameSnake)}`,
          ],
        ],
        "inject_swagger_config",
      ),
    ),
  );

export { inject_swagger_config };
