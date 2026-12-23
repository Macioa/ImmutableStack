/**
 * Writes the dev environment config.exs with UI variables, CORS and the allowed env keys.
 *
 * @module generators/init_configs/gen_devcfgenv
 * @example
 * ```ts
 * import { gen_dev_config_env } from "@/generators/init_configs/gen_devcfgenv";
 * await gen_dev_config_env(appData);
 * ```
 */
import { envConfigDir } from "@/utils/config_paths";

import { generateFile } from "@/generators/index";
import { AppData } from "@/readers/get_app_data";
import { devCorsConfig } from "@/utils/cors";
import { relaxedSecurityHeadersConfig } from "@/utils/security_headers";

const gen_dev_config_env = async ({
  UmbrellaDir,
  AppNameCamel,
  AppNameSnake,
  Database: _Database,
}: AppData) => {
  const filename = "config.exs",
    dir = envConfigDir(UmbrellaDir, "dev"),
    content = `import Config

# The UI calls the server on PORT, so a project on another port talks to its own server
web_port = System.get_env("PORT", "4000")

# Set UI variables
config :${AppNameSnake}, :ui,
  app_name: "${AppNameCamel}",
  API_URL: "http://localhost:#{web_port}/api/",
  SOCKET_URL: "ws://localhost:#{web_port}/socket"

# Databases: immutable -add_db appends each one's config at the end of this file

# For development, we disable any cache and enable
# debugging and code reloading.
#
# The watchers configuration can be used to run external
# watchers to your application. For example, we can use it
# to bundle .js and .css sources.
${devCorsConfig(AppNameSnake)}

config :${AppNameSnake}_web, ${AppNameCamel}Web.Endpoint,
  # Bound to every interface, so other machines can connect. Change to \`ip: {127, 0, 0, 1}\` to
  # prevent that.
  http: [ip: {0, 0, 0, 0}, port: 4000],
  check_origin: false,
  code_reloader: true,
  debug_errors: true,
  secret_key_base: "gU20Dle/0HOrq6LTY4AdzGi8GZ9kGO28xbIEhQmGTKA0D9mJQwbtFbUxL5Y9Oyj6",
  watchers: []

# Enable dev routes for dashboard
config :${AppNameSnake}_web, dev_routes: true

# Do not include metadata nor timestamps in development logs
config :logger, :console, format: "[$level] $message\n"

# Initialize plugs at runtime for faster development compilation
config :phoenix, :plug_init_mode, :runtime

# Set a higher stacktrace during development. Avoid configuring such
# in production as building large stacktraces may be expensive.
config :phoenix, :stacktrace_depth, 20

${relaxedSecurityHeadersConfig(AppNameSnake)}
`;

  return generateFile(
    {
      filename,
      dir,
      content,
    },
    "gen_dev_config_env",
  );
};

export { gen_dev_config_env };
