/**
 * Adds Swagger to a Phoenix app's router: its spec at /openapi.json (served by the core app's
 * Swagger.Spec plug, with the app's ApiSpec merged in at runtime), Swagger UI at /swaggerui and
 * its OAuth2 redirect page, all behind the `serve_swagger` flag. It goes before the dev routes.
 *
 * @module injectors/init_phoenix/inject_swagger_route
 * @example
 * ```ts
 * import { inject_swagger_route } from "@/injectors/init_phoenix/inject_swagger_route";
 * import { webSwagger } from "@/generators/init_phoenix/gen_swagger";
 * await inject_swagger_route(appData, webSwagger(appData));
 * ```
 */
import { inject_file, Injection, InjectType as T } from "../index";
import { AppData } from "../../readers/get_app_data";
import type { SwaggerApp } from "../../generators/init_phoenix/gen_swagger";

const swaggerRoutes = ({ AppNameCamel, AppNameSnake }: AppData, { app, spec }: SwaggerApp) =>
  `  # Swagger UI for this app's /api: the spec its release wrote, with runtime URLs merged in
  if Application.compile_env(:${AppNameSnake}, [:swagger, :serve_swagger], true) do
    scope "/" do
      get("/openapi.json", ${AppNameCamel}.Swagger.Spec, app: :${app}, spec: ${spec})

      get("/swaggerui", OpenApiSpex.Plug.SwaggerUI,
        path: "/openapi.json",
        persist_authorization: true,
        oauth: [client_id: "swagger", use_pkce_with_authorization_code_grant: true]
      )

      get("/oauth2-redirect.html", OpenApiSpex.Plug.SwaggerUIOAuth2Redirect, [])
    end
  end

`;

/** The dev routes, with the comment phx.new puts above them in the web app */
const DEV_ROUTES_WITH_PHX_NEW_COMMENT =
  /(  # Enable LiveDashboard in development\n)?  if Application\.compile_env\(:\w+, :dev_routes\) do/;

const inject_swagger_route = async (appData: AppData, swaggerApp: SwaggerApp) => {
  const injections: Injection[] = [
    [
      T.BEFORE,
      DEV_ROUTES_WITH_PHX_NEW_COMMENT,
      swaggerRoutes(appData, swaggerApp),
    ],
  ];

  return inject_file({ file: swaggerApp.router, injections }, "inject_swagger_route");
};

export { inject_swagger_route };
