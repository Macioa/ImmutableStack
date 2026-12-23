/**
 * Adds imm_spec_n_swag's flags to every env config, once per file: auto_swagger (a release writes
 * each app's OpenAPI spec) and serve_swagger (each app serves Swagger UI at /swaggerui), both on.
 * Its ImmutableStack settings go in config.exs once: the error body, RequireAccess scopes,
 * auth_tags, the paging and filter params and the endpoint's headers. And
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

const SWAGGER_FLAGS = `
# Swagger: a release writes each app's OpenAPI spec (auto_swagger), and each app serves
# Swagger UI at /swaggerui (serve_swagger)
config :imm_spec_n_swag,
  auto_swagger: true,
  serve_swagger: true
`;

const SETTINGS_MARKER = "config :imm_spec_n_swag,\n  error_schema:";

const swaggerSettings = (
  AppNameCamel: string,
) => `# imm_spec_n_swag: mix swagger.update's typed OpenAPI specs, with ImmutableStack's error
# bodies, RequireAccess scopes, auth_tags, paging and filter params, and endpoint headers
config :imm_spec_n_swag,
  error_schema: {ImmSpecNSwag.ImmErrorBody, :t},
  scopes: ImmSpecNSwag.ImmAccess,
  imm_auth_tags: true,
  pager: {${AppNameCamel}.Utils.Paginate, :split_page_opts},
  schema_filter: {${AppNameCamel}.Utils.DynamicQuery, :by_schema},
  response_headers: ImmSpecNSwag.ImmHeaders,
  request_headers: ImmSpecNSwag.ImmHeaders

`;

/** The ImmutableStack settings, once, in config.exs before it imports the env config */
const inject_swagger_settings = ({ UmbrellaDir, AppNameCamel }: AppData) =>
  inject_once(
    join(UmbrellaDir, "config", "config.exs"),
    SETTINGS_MARKER,
    [
      [
        InjectType.BEFORE,
        /import_config "#\{config_env\(\)\}\/config\.exs"/,
        swaggerSettings(AppNameCamel),
      ],
    ],
    "inject_swagger_config",
  );

const inject_swagger_config = (appData: AppData) => {
  const { UmbrellaDir } = appData;
  return Promise.all([
    inject_swagger_settings(appData),
    ...CONFIG_ENVS.map((env) =>
      inject_once(
        envConfigFile(UmbrellaDir, env),
        MARKER,
        [
          [
            InjectType.REPLACE,
            /[\s\S]*/,
            (content: string) => `${content.trimEnd()}\n${SWAGGER_FLAGS}`,
          ],
        ],
        "inject_swagger_config",
      ),
    ),
  ]);
};

/**
 * mix release (imm.release) compiles with IMM_RELEASE_COMPONENTS set to the apps it holds (all of
 * them when none is named). A compiler runs once for the whole umbrella, before some apps compile,
 * so the specs are written by an alias, after the compile. A release of only databases holds no
 * imm_spec_n_swag, so it has no swagger.update task and no spec to write.
 */
const releaseSwagger = `  defp release_swagger(_args) do
    released = "IMM_RELEASE_COMPONENTS" |> System.get_env("") |> String.split(",", trim: true)

    if released != [] and Mix.Task.get("swagger.update"),
      do: Mix.Task.run("swagger.update", ["--auto" | released])
  end

`;

/** Earlier injectors leave `defp aliases do` unindented until the format pass */
const ALIASES_FN_ANY_INDENT = /(\n[ \t]*defp aliases do)/;

const withSwaggerAlias = (content: string) =>
  content.includes("release_swagger")
    ? content
    : content
        .replace(/(\n(\s*)setup: \[[^\]]*\],\n)/, `$1$2compile: ["compile", &release_swagger/1],\n`)
        .replace(ALIASES_FN_ANY_INDENT, `\n${releaseSwagger.trimEnd()}\n$1`);

const inject_swagger_alias = ({ UmbrellaDir }: AppData) =>
  inject_once(
    join(UmbrellaDir || "", "mix.exs"),
    "release_swagger",
    [[InjectType.REPLACE, /[\s\S]*/, withSwaggerAlias]],
    "inject_swagger_alias",
  );

export { inject_swagger_config, inject_swagger_alias };
