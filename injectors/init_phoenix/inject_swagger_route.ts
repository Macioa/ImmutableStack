/**
 * Adds Swagger UI (OpenApiSpex) at /dev/swaggerui, next to the LiveDashboard in the web router's dev
 * routes. It reads /openapi.json, the spec `mix swagger.update` writes to priv/static, and its OAuth2
 * redirect page sits at /dev/oauth2-redirect.html, where Swagger UI looks for it by default.
 *
 * @module injectors/init_phoenix/inject_swagger_route
 * @example
 * ```ts
 * import { inject_swagger_route } from "@/injectors/init_phoenix/inject_swagger_route";
 * await inject_swagger_route(appData, "web");
 * ```
 */
import path from "path";
import { inject_file, Injection, InjectType as T } from "../index";
import { AppData } from "../../readers/get_app_data";

const inject_swagger_route = async ({ AppDir, AppNameSnake }: AppData, webName: string = "web") => {
  const WebDir = path.join(AppDir, `${AppNameSnake}_${webName}`),
    file = path.join(WebDir, `lib/${AppNameSnake}_web/router.ex`),
    injections: Injection[] = [
      [
        T.AFTER,
        // phx.new writes it without parens; the formatter adds them later
        /live_dashboard[\s(]+"\/dashboard".*\n/,
        `      # The spec \`mix swagger.update\` writes to priv/static/openapi.json
      get("/swaggerui", OpenApiSpex.Plug.SwaggerUI,
        path: "/openapi.json",
        persist_authorization: true,
        oauth: [client_id: "swagger", use_pkce_with_authorization_code_grant: true]
      )

      get("/oauth2-redirect.html", OpenApiSpex.Plug.SwaggerUIOAuth2Redirect, [])
`,
      ],
    ];

  return inject_file({ file, injections }, "inject_swagger_route");
};

export { inject_swagger_route };
