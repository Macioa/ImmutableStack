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
import { rewrite_file } from "../shared/whole_file";

const JASON = "# Use Jason for JSON parsing in Phoenix\n";

const PROD = "if config_env() == :prod do\n";

const MARKER = ":security_headers,";

/** Inserts block before anchor once, and leaves a file without the anchor alone */
const insertBefore = (anchor: string, block: string) => (content: string) =>
  content.includes(MARKER) || !content.includes(anchor)
    ? content
    : content.replace(anchor, `${block}\n${anchor}`);

const inject_security_headers_config = ({ UmbrellaDir, AppNameSnake }: AppData) => {
  const configDir = join(UmbrellaDir, "config");

  return Promise.all([
    rewrite_file(
      join(configDir, "config.exs"),
      insertBefore(JASON, securityHeadersConfig(AppNameSnake)),
      "inject_security_headers_config",
    ),
    rewrite_file(
      join(configDir, "runtime.exs"),
      insertBefore(PROD, runtimeSecurityHeadersConfig(AppNameSnake)),
      "inject_security_headers_config",
    ),
  ]);
};

export { inject_security_headers_config };
