/**
 * Adds the opt-in servers and Playwright config for passkey browser tests, plus the auth endpoint's secret, to test config.
 *
 * @module injectors/add_auth/add_auth_test_config
 * @example
 * ```ts
 * import { add_auth_test_config } from "@/injectors/add_auth/add_auth_test_config";
 * add_auth_test_config(apiAppData);
 * ```
 */
import { envConfigFile } from "@/utils/config_paths";
import { inject_once, Injection, InjectType } from "..";
import { ApiAppData } from "@/generators/add_api";

import crypto from "crypto";

/** Opt-in servers and Playwright for the passkey browser tests, plus the auth endpoint's secret */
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

# The page may call the auth app only when the security headers' CSP lists its origin
config :${AppNameSnake}, :ui, ${ApiNameSnake.toUpperCase()}_URL: "http://localhost:#{System.get_env("${ApiPortEnv || "AUTH_PORT"}", "${ApiPort || 4001}")}"

config :${AppNameSnake}_web, ${AppNameCamel}Web.Endpoint, server: browser_tests?, check_origin: false

# The dev dashboard and its Admin tab are tested through their real route
config :${AppNameSnake}_${ApiNameSnake}, dev_routes: true

# Tests send the notices of admin changes themselves (Accounts.NoticeMailer)
config :${AppNameSnake}_${ApiNameSnake}, :notice_mailer, false

# runtime.exs puts the web endpoint on PORT (4000) in every environment.
config :${AppNameSnake}, CORSPlug,
  origin: ["http://localhost:#{System.get_env("PORT", "4000")}", "http://localhost:4002"],
  credentials: true

# test_helper starts \`playwright run-server\` with node: on Windows the Erlang port
# cannot execute the playwright CLI script directly.
config :phoenix_test,
  otp_app: :${AppNameSnake}_web,
  endpoint: ${AppNameCamel}Web.Endpoint,
  playwright: [
    browser: :chromium,
    ws_endpoint: "ws://127.0.0.1:3333/",
    timeout: 10_000,
    browser_launch_timeout: 30_000
  ]
`;

const add_auth_test_config = async (apiAppData: ApiAppData) => {
  const { UmbrellaDir } = apiAppData,
    testConfigWhoseAuthDbPartAddDbWrites = envConfigFile(UmbrellaDir, "test"),
    marker = "config :pbkdf2_elixir, :rounds, 1",
    fastHashing: Injection[] = [
      [
        InjectType.REPLACE,
        /import Config\n/,
        (content: string) =>
          content.replace(
            /import Config\n/,
            `import Config\n\n# Only in tests, remove the complexity from the password hashing algorithm\nconfig :pbkdf2_elixir, :rounds, 1\n\n`,
          ),
      ],
    ],
    browserTests: Injection[] = [
      [
        InjectType.REPLACE,
        /[\s\S]*/,
        (content: string) => `${content.trimEnd()}\n${browserTestConfig(apiAppData)}`,
      ],
    ],
    _hashed = await inject_once(
      testConfigWhoseAuthDbPartAddDbWrites,
      marker,
      fastHashing,
      "add_auth_test_config",
    ),
    browsed = await inject_once(
      testConfigWhoseAuthDbPartAddDbWrites,
      "config :phoenix_test",
      browserTests,
      "add_auth_test_config",
    );

  return browsed;
};

export { add_auth_test_config };
