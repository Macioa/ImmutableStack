/**
 * Adds the security headers config: the strict base to config/config.exs, before phx.new's Jason line, and
 * CSP_CONNECT_SRC to config/runtime.exs, before its prod block. Dev and docker relax it in their own files.
 *
 * @module injectors/init_phoenix/inject_security_headers_config
 * @example
 * ```ts
 * import { inject_security_headers_config } from "@/injectors/init_phoenix/inject_security_headers_config";
 * await inject_security_headers_config(appData);
 * ```
 */
import { join } from "@/utils/path";
import { AppData } from "@/readers/get_app_data";
import { runtimeSecurityHeadersConfig, securityHeadersConfig } from "@/utils/security_headers";
import { inject_before_prod, insert_once_before } from "../shared/runtime_config";
import { rewrite_file } from "../shared/whole_file";

const JASON = "# Use Jason for JSON parsing in Phoenix\n";

const MARKER = ":security_headers,";

const inject_security_headers_config = (appData: AppData) => {
  const { UmbrellaDir, AppNameSnake, AppNameCamel } = appData;

  return Promise.all([
    rewrite_file(
      join(UmbrellaDir, "config", "config.exs"),
      insert_once_before(JASON, { marker: MARKER, block: securityHeadersConfig(AppNameSnake) }),
      "inject_security_headers_config",
    ),
    inject_before_prod(
      appData,
      { marker: MARKER, block: runtimeSecurityHeadersConfig(AppNameSnake, AppNameCamel) },
      "inject_security_headers_config",
    ),
  ]);
};

export { inject_security_headers_config };
