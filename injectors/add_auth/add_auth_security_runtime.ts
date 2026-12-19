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
import { ApiAppData } from "@/generators/add_api";
import { inject_before_prod } from "../shared/runtime_config";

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

const add_auth_security_runtime = (appData: ApiAppData) =>
  inject_before_prod(
    appData,
    {
      marker: `${appData.AppNameCamel}.SecurityEnv.config(`,
      block: securityConfig(appData.AppNameCamel),
    },
    "add_auth_security_runtime",
  );

export { add_auth_security_runtime };
