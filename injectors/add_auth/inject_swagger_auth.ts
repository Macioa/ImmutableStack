/**
 * Adds sign in to Swagger UI: the auth app's OAuth2 security scheme (email and password, or a
 * configured OAuth provider, sending the access token as a Bearer header) in the web app's ApiSpec
 * and in the auth app's own, and Swagger's routes in the auth app's router. Then runs
 * `mix swagger.update` so the specs are there before the first release.
 *
 * @module injectors/add_auth/inject_swagger_auth
 * @example
 * ```ts
 * import { inject_swagger_auth, swagger_update } from "@/injectors/add_auth/inject_swagger_auth";
 * await inject_swagger_auth(apiAppData);
 * await swagger_update(apiAppData);
 * ```
 */
import { rewrite_if_exists } from "../shared/whole_file";
import { execute } from "@/runners";
import { log } from "@/utils/logger";
import { ApiAppData } from "@/generators/add_api";
import { apiSwagger, webSwagger, SwaggerApp } from "@/generators/init_phoenix/gen_swagger";
import { inject_swagger_route } from "@/injectors/init_phoenix/inject_swagger_route";

const security = `,
      components: %{securitySchemes: %{"auth" => auth_scheme()}},
      security: [%{"auth" => []}]`;

/** base: an Elixir expression for where the browser reaches the auth app ("" on the auth app itself)
 */
const authScheme = (base: string, description: string) => `
  # Swagger UI's Authorize button: email and password, or a configured OAuth provider (PKCE)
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

/** The web app reaches auth on its own server
 */
const webAuthUrl = (AppNameSnake: string) => `
  # Where the browser reaches the auth app: AUTH_URL when it runs on its own (compose isolated),
  # the UI's AUTH_URL in development, else AUTH_PORT on this host (one server, or a cluster)
  defp auth_url do
    System.get_env("AUTH_URL") || Application.get_env(:${AppNameSnake}, :ui, [])[:AUTH_URL] ||
      "http://localhost:#{System.get_env("AUTH_PORT", "4001")}"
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

/** add_auth wrote the auth app's router over the one add_api gave Swagger's routes to */
const restore_swagger_routes_on_auth_router = (apiAppData: ApiAppData, auth: SwaggerApp) =>
  inject_swagger_route(apiAppData, auth);

const inject_swagger_auth = async (apiAppData: ApiAppData) => {
  const { AppNameSnake } = apiAppData,
    auth = apiSwagger(apiAppData, apiAppData),
    web = await inject_auth_scheme(
      webSwagger(apiAppData),
      authScheme(
        "auth_url()",
        "Signs in through the auth app and sends its access token as a Bearer header.",
      ) + webAuthUrl(AppNameSnake),
    ),
    own = await inject_auth_scheme(
      auth,
      authScheme(`""`, "Signs in on this app and sends its access token as a Bearer header."),
    ),
    routes = await restore_swagger_routes_on_auth_router(apiAppData, auth);
  return [web, own, routes].flat();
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

export { inject_swagger_auth, swagger_update };
