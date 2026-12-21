/**
 * Writes Swagger for every Phoenix app: an app's ApiSpec module, which `ImmSpecNSwag.Spec` merges
 * over its spec at runtime, and the core app's requests test. The Swagger modules, the
 * `mix swagger.update` task and its config live in imm_spec_n_swag.
 *
 * @module generators/init_phoenix/gen_swagger
 * @example
 * ```ts
 * import { gen_swagger, gen_api_spec, webSwagger } from "@/generators/init_phoenix/gen_swagger";
 * await gen_swagger(appData);
 * await gen_api_spec(appData, webSwagger(appData));
 * ```
 */
import { join } from "../../utils/path";
import { generateFile } from "..";
import { gen_swagger_requests } from "./gen_swagger_requests";
import { AppData } from "../../readers/get_app_data";

/**
 * A Phoenix app that serves Swagger: its OTP app, the lib dir its ApiSpec goes in, its router
 * file and its ApiSpec module
 */
type SwaggerApp = { app: string; libDir: string; router: string; spec: string };

const webSwagger = (
  { AppDir, AppNameSnake, AppNameCamel }: AppData,
  webName: string = "web",
): SwaggerApp => {
  const app = `${AppNameSnake}_${webName}`,
    libDir = join(AppDir, app, "lib", `${AppNameSnake}_web`);
  return {
    app,
    libDir,
    router: join(libDir, "router.ex"),
    spec: `${AppNameCamel}Web.ApiSpec`,
  };
};

const apiSwagger = (
  { AppDir, AppNameSnake }: AppData,
  {
    ApiNameSnake,
    ApiNameCamel,
  }: { ApiNameSnake: string; ApiNameCamel: string },
): SwaggerApp => {
  const app = `${AppNameSnake}_${ApiNameSnake}`,
    libDir = join(AppDir || "", app, "lib", app);
  return {
    app,
    libDir,
    router: join(libDir, "router.ex"),
    spec: `${ApiNameCamel}.ApiSpec`,
  };
};

const apiSpec = (
  { AppNameCamel: _AppNameCamel }: AppData,
  { spec }: SwaggerApp,
) => `defmodule ${spec} do
  @moduledoc """
  What \`ImmSpecNSwag.Spec\` merges over this app's spec each time it serves /openapi.json:
  the server and, once auth is added, its security schemes, with URLs from the runtime config.

  ## Examples

      iex> ${spec}.overrides() |> Map.has_key?(:servers)
      true
  """

  @doc "Deep-merged over the written spec."
  def overrides do
    %{
      servers: [%{url: "/"}]
    }
  end
end
`;

/** An app's ApiSpec, next to its router */
const gen_api_spec = (appData: AppData, swaggerApp: SwaggerApp) =>
  generateFile(
    {
      dir: swaggerApp.libDir,
      filename: "api_spec.ex",
      content: apiSpec(appData, swaggerApp),
    },
    "gen_api_spec",
  );

/** The core app's Swagger pieces: the requests test (the rest is imm_spec_n_swag) */
const gen_swagger = (appData: AppData) => gen_swagger_requests(appData);

export { gen_swagger, gen_api_spec, webSwagger, apiSwagger };
export type { SwaggerApp };
