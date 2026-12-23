/**
 * Adds sign in to Swagger UI: the auth app's OAuth2 security scheme (email and password, or a
 * configured OAuth provider, sending the access token as a Bearer header) in the ApiSpec of the web
 * app and of every add_api app, in the auth app's own, and Swagger's routes in the auth app's
 * router. Then runs `mix swagger.update` so the specs are there before the first release. An API
 * app added after auth gets the scheme from add_api (`inject_api_auth_scheme`).
 *
 * The web and API apps reach auth on its own server: at AUTH_URL when auth runs on its own (compose
 * isolated), at the UI's AUTH_URL in development, else at AUTH_PORT on this host.
 *
 * @module injectors/add_auth/inject_swagger_auth
 * @example
 * ```ts
 * import { inject_swagger_auth, swagger_update } from "@/injectors/add_auth/inject_swagger_auth";
 * await inject_swagger_auth(apiAppData);
 * await swagger_update(apiAppData);
 * ```
 */
import { existsSync, readdirSync } from "fs";
import { rewrite_if_exists } from "../shared/whole_file";
import { join } from "@/utils/path";
import { execute } from "@/runners";
import { log } from "@/utils/logger";
import { ApiAppData } from "@/generators/add_api";
import type { AppNames } from "@/readers/get_app_data";
import { apiSwagger, webSwagger, SwaggerApp } from "@/generators/init_phoenix/gen_swagger";
import { inject_swagger_route } from "@/injectors/init_phoenix/inject_swagger_route";

const security = `,
      components: %{securitySchemes: %{"auth" => auth_scheme()}},
      security: [%{"auth" => []}]`;

const authScheme = (base: string, description: string) => `
  defp auth_scheme do
    auth_url = ${base}
    token_url = auth_url <> "/api/oauth/token"

    %{
      type: "oauth2",
      description: "${description}",
      flows: %{
        password: %{tokenUrl: token_url, scopes: %{}},
        authorizationCode: %{authorizationUrl: auth_url <> "/oauth/authorize", tokenUrl: token_url, scopes: %{}}
      }
    }
  end
`;

const webAuthUrl = ({ AppNameSnake, AppNameCamel }: AppNames) => `
  defp auth_url do
    ${AppNameCamel}.Settings.get("AUTH_URL") || Application.get_env(:${AppNameSnake}, :ui, [])[:AUTH_URL] ||
      "http://localhost:#{${AppNameCamel}.Settings.get("AUTH_PORT", "4001")}"
  end
`;

/** Only once: the scheme's name marks a spec that already has it
 */
const with_auth = (functions: string) => (content: string) =>
  content.includes("auth_scheme()")
    ? content
    : content
        .replace(/servers: \[%\{url: "\/"\}\]/, (match) => match + security)
        .replace(/\n  end\nend\s*$/, `\n  end\n${functions}end\n`);

const inject_auth_scheme = ({ libDir }: SwaggerApp, functions: string) =>
  rewrite_if_exists(`${libDir}/api_spec.ex`, with_auth(functions), "inject_swagger_auth");

/** An app on its own server signs in through the auth app's */
const inject_api_auth_scheme = (names: AppNames, app: SwaggerApp) =>
  inject_auth_scheme(
    app,
    authScheme(
      "auth_url()",
      "Signs in through the auth app and sends its access token as a Bearer header.",
    ) + webAuthUrl(names),
  );

/** The add_api apps (each <app>_<api> with an ApiSpec), but for the auth app */
const other_api_apps = ({ AppDir }: { AppDir: string }, auth: SwaggerApp, web: SwaggerApp) =>
  readdirSync(AppDir)
    .filter((dir) => ![auth.app, web.app].includes(dir))
    .map((dir) => ({
      app: dir,
      libDir: join(AppDir, dir, "lib", dir),
      router: "",
      spec: "",
    }))
    .filter(({ libDir }) => existsSync(join(libDir, "api_spec.ex")));

/** add_auth wrote the auth app's router over the one add_api gave Swagger's routes to */
const restore_swagger_routes_on_auth_router = (apiAppData: ApiAppData, auth: SwaggerApp) =>
  inject_swagger_route(apiAppData, auth);

const inject_swagger_auth = async (apiAppData: ApiAppData) => {
  const auth = apiSwagger(apiAppData, apiAppData),
    webApp = webSwagger(apiAppData),
    web = await inject_api_auth_scheme(apiAppData, webApp),
    apis = await Promise.all(
      other_api_apps(apiAppData, auth, webApp).map((app) =>
        inject_api_auth_scheme(apiAppData, app),
      ),
    ),
    own = await inject_auth_scheme(
      auth,
      authScheme(`""`, "Signs in on this app and sends its access token as a Bearer header."),
    ),
    routes = await restore_swagger_routes_on_auth_router(apiAppData, auth);
  return [web, apis, own, routes].flat();
};

/** Writes every app's spec; a failure only warns, since a release or a later run writes them
 */
const swagger_update = async ({ UmbrellaDir }: ApiAppData) =>
  execute({ command: "mix swagger.update", dir: UmbrellaDir }, "swagger_update").catch(
    (error: unknown) => (
      log({ level: 1, color: "YELLOW" }, `\nWarning: mix swagger.update failed: ${error}`),
      []
    ),
  );

export { inject_swagger_auth, inject_api_auth_scheme, swagger_update };
