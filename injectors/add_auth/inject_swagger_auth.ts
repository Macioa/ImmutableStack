/**
 * Adds the auth app's OAuth2 security scheme to the web app's ApiSpec (Swagger UI signs in with email
 * and password, or a configured OAuth provider, and sends the access token as a Bearer header), then
 * runs `mix swagger.update` so the served spec has it.
 *
 * @module injectors/add_auth/inject_swagger_auth
 * @example
 * ```ts
 * import { inject_swagger_auth, swagger_update } from "@/injectors/add_auth/inject_swagger_auth";
 * await inject_swagger_auth(apiAppData);
 * await swagger_update(apiAppData);
 * ```
 */
import path from "path";
import { existsSync } from "fs";
import { inject_file, Injection, InjectType as T } from "../index";
import { execute } from "@/runners";
import { log } from "@/utils/logger";
import { ApiAppData } from "@/generators/add_api";

const security = `,
      components: %{securitySchemes: %{"auth" => auth_scheme()}},
      security: [%{"auth" => []}]`;

const authScheme = (AppNameSnake: string) => `
  # Swagger UI's Authorize button: email and password, or a configured OAuth provider (PKCE)
  defp auth_scheme do
    auth_url = Application.get_env(:${AppNameSnake}, :ui, [])[:AUTH_URL] || "http://localhost:4001"
    token_url = auth_url <> "/api/oauth/token"

    %{
      type: "oauth2",
      description: "Signs in through the auth app and sends its access token as a Bearer header.",
      flows: %{
        password: %{tokenUrl: token_url, scopes: %{}},
        authorizationCode: %{authorizationUrl: auth_url <> "/oauth/authorize", tokenUrl: token_url, scopes: %{}}
      }
    }
  end
`;

// Only once: the scheme's name marks a spec that already has it
const with_auth = (AppNameSnake: string) => (content: string) =>
  content.includes("auth_scheme()")
    ? content
    : content
        .replace(/servers: \[%\{url: "\/"\}\]/, (match) => match + security)
        .replace(/\n  end\nend\s*$/, `\n  end\n${authScheme(AppNameSnake)}end\n`);

const inject_swagger_auth = async ({ WebDir, AppNameSnake }: ApiAppData) => {
  const file = path.join(WebDir || "", `lib/${AppNameSnake}_web/api_spec.ex`),
    injections: Injection[] = [[T.REPLACE, /[\s\S]*/, with_auth(AppNameSnake)]];

  return existsSync(file) ? inject_file({ file, injections }, "inject_swagger_auth") : [];
};

// Regenerates priv/static/openapi.json; a failure only warns, since the spec can be updated later
const swagger_update = async ({ UmbrellaDir }: ApiAppData) =>
  execute({ command: "mix swagger.update", dir: UmbrellaDir }, "swagger_update").catch(
    (error: unknown) => (
      log({ level: 1, color: "YELLOW" }, `\nWarning: mix swagger.update failed: ${error}`),
      []
    ),
  );

export { inject_swagger_auth, swagger_update };
