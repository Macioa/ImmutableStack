import { envConfigFile } from "@/utils/config_paths";
import { inject_file, Injection, InjectType } from "..";
import { ApiAppData } from "@/generators/add_api";

import crypto from "crypto";

// Opt-in servers and Playwright for the passkey browser tests, plus the auth endpoint's secret
const browserTestConfig = ({
  AppNameSnake,
  AppNameCamel,
  ApiNameSnake,
  ApiNameCamel,
  ApiPort,
  ApiPortEnv,
}: ApiAppData) => `
# BROWSER_TESTS=1 runs both servers for the Playwright passkey tests. The dev build of the
# UI calls the auth app on ${ApiPortEnv || "AUTH_PORT"}, so the auth server takes that port then.
browser_tests? = System.get_env("BROWSER_TESTS") == "1"

config :${AppNameSnake}_${ApiNameSnake}, ${ApiNameCamel}.Endpoint,
  http: [ip: {127, 0, 0, 1}, port: if(browser_tests?, do: String.to_integer(System.get_env("${ApiPortEnv || "AUTH_PORT"}", "${ApiPort || 4001}")), else: 4003)],
  secret_key_base: "${crypto.randomBytes(48).toString("base64")}",
  server: browser_tests?

config :${AppNameSnake}_web, ${AppNameCamel}Web.Endpoint, server: browser_tests?, check_origin: false

# runtime.exs puts the web endpoint on PORT (4000) in every environment.
config :${AppNameSnake}, CORSPlug, origin: ["http://localhost:#{System.get_env("PORT", "4000")}", "http://localhost:4002"]

# test_helper starts \`playwright run-server\` with node: on Windows the Erlang port
# cannot execute the playwright CLI script directly.
config :phoenix_test,
  otp_app: :${AppNameSnake}_web,
  endpoint: ${AppNameCamel}Web.Endpoint,
  playwright: [browser: :chromium, ws_endpoint: "ws://127.0.0.1:3333/"]
`;

const add_auth_test_config = async (apiAppData: ApiAppData) => {
  // The auth database's test config comes from add_db auth
  const // The auth database's test config comes from add_db auth
    { UmbrellaDir } = apiAppData,
    file = envConfigFile(UmbrellaDir, "test"),
    marker = "config :pbkdf2_elixir, :rounds, 1",
    injections: Injection[] = [
      [
        InjectType.REPLACE,
        /import Config\n/,
        (content: string) => {
          if (content.includes(marker)) return content;

          return content.replace(
            /import Config\n/,
            `import Config\n\n# Only in tests, remove the complexity from the password hashing algorithm\nconfig :pbkdf2_elixir, :rounds, 1\n\n`,
          );
        },
      ],
      [
        InjectType.REPLACE,
        /[\s\S]*/,
        (content: string) =>
          content.includes("config :phoenix_test")
            ? content
            : `${content.trimEnd()}\n${browserTestConfig(apiAppData)}`,
      ],
    ];

  return inject_file({ file, injections }, "add_auth_test_config");
};

export { add_auth_test_config };
