/**
 * Adds the Swagger flags to every env config, once per file: auto_swagger (a release writes each
 * app's OpenAPI spec) and serve_swagger (each app serves Swagger UI at /swaggerui), both on. And
 * the umbrella's `compile` alias that writes the spec of each app a release holds, once they compile.
 *
 * @module injectors/init_phoenix/inject_swagger_config
 * @example
 * ```ts
 * import { inject_swagger_config } from "@/injectors/init_phoenix/inject_swagger_config";
 * await inject_swagger_config(appData);
 * await inject_swagger_alias(appData);
 * ```
 */
import { inject_once, InjectType } from "..";
import { AppData } from "@/readers/get_app_data";
import { CONFIG_ENVS, envConfigFile } from "@/utils/config_paths";
import { join } from "@/utils/path";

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

/**
 * mix release (imm.release) compiles with IMM_RELEASE_COMPONENTS set to the apps it holds (all of
 * them when none is named). A compiler runs once for the whole umbrella, before some apps compile,
 * so the specs are written by an alias, after the compile.
 */
const releaseSwagger = `  # mix release (imm.release) compiles with IMM_RELEASE_COMPONENTS: every app it holds, or all of
  # them when no component is named. Each one with a router gets its spec, when auto_swagger is on.
  defp release_swagger(_args) do
    released = "IMM_RELEASE_COMPONENTS" |> System.get_env("") |> String.split(",", trim: true)
    if released != [], do: Mix.Task.run("swagger.update", ["--auto" | released])
  end

`;

/** Earlier injectors leave `defp aliases do` unindented until the format pass */
const ALIASES_FN_ANY_INDENT = /(\n[ \t]*defp aliases do)/;

const withSwaggerAlias = (content: string) =>
  content.includes("release_swagger")
    ? content
    : content
        .replace(
          /(\n(\s*)setup: \[[^\]]*\],\n)/,
          `$1$2# A release writes the Swagger spec of each app it holds, after they all compile\n$2compile: ["compile", &release_swagger/1],\n`,
        )
        .replace(ALIASES_FN_ANY_INDENT, `\n${releaseSwagger.trimEnd()}\n$1`);

const inject_swagger_alias = ({ UmbrellaDir }: AppData) =>
  inject_once(
    join(UmbrellaDir || "", "mix.exs"),
    "release_swagger",
    [[InjectType.REPLACE, /[\s\S]*/, withSwaggerAlias]],
    "inject_swagger_alias",
  );

export { inject_swagger_config, inject_swagger_alias };
