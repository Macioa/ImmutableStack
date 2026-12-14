/**
 * Applies SecurityEnv in config/runtime.exs: sign-in lockout, session limits, REQUIRE_2FA, ALLOW_EMAIL_CODES and the OAuth token key, all read from env at boot. Prod raises without OAUTH_TOKEN_KEY.
 *
 * @module injectors/add_auth/add_auth_security_runtime
 * @example
 * ```ts
 * import { add_auth_security_runtime } from "@/injectors/add_auth/add_auth_security_runtime";
 * await add_auth_security_runtime(apiAppData);
 * ```
 */
import { join } from "@/utils/path";
import { ApiAppData } from "@/generators/add_api";
import { rewrite_file } from "../shared/whole_file";

const PROD = "if config_env() == :prod do\n";

const securityConfig = (AppNameCamel: string) => `System.get_env()
|> Map.put(
  "OAUTH_TOKEN_KEY",
  ${AppNameCamel}.Secrets.env("OAUTH_TOKEN_KEY") || System.get_env("OAUTH_TOKEN_KEY")
)
|> ${AppNameCamel}.SecurityEnv.config(
  key_required: config_env() == :prod and Code.ensure_loaded?(${AppNameCamel}.AuthRepo)
)
|> Enum.each(fn {app, settings} -> config(app, settings) end)
`;

/** Placed before phx.new's prod block, which the release injectors rewrite */
const securityBeforeProd = (AppNameCamel: string) => (content: string) =>
  content.includes(`${AppNameCamel}.SecurityEnv.config(`) || !content.includes(PROD)
    ? content
    : content.replace(PROD, `${securityConfig(AppNameCamel)}\n${PROD}`);

const add_auth_security_runtime = ({ UmbrellaDir, AppNameCamel }: ApiAppData) =>
  rewrite_file(
    join(UmbrellaDir, "config", "runtime.exs"),
    securityBeforeProd(AppNameCamel),
    "add_auth_security_runtime",
  );

export { add_auth_security_runtime };
