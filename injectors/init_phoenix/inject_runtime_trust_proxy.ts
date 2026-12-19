/**
 * Adds TRUST_PROXY to config/runtime.exs: whether requests come through a load balancer whose x-real-ip header the ClientIp plug believes. Off unless set, as the cluster compose does.
 *
 * @module injectors/init_phoenix/inject_runtime_trust_proxy
 * @example
 * ```ts
 * import { inject_runtime_trust_proxy } from "@/injectors/init_phoenix/inject_runtime_trust_proxy";
 * await inject_runtime_trust_proxy(appData);
 * ```
 */
import { join } from "@/utils/path";
import { AppData } from "@/readers/get_app_data";
import { rewrite_file } from "../shared/whole_file";

const PROD = "if config_env() == :prod do\n";

const trustProxyConfig = ({ AppNameCamel, AppNameSnake }: AppData) =>
  `# Behind a load balancer (compose.cluster.yaml), TRUST_PROXY=true takes each client's IP from the
# x-real-ip header (${AppNameCamel}.Plugs.ClientIp). Off by default.
#
# !! SECURITY WARNING: IP SPOOFING !!
# Set TRUST_PROXY=true ONLY when the app can NOT be reached directly from the public internet (all
# traffic is forced through the proxy) AND the proxy overwrites x-real-ip on every request.
# Otherwise anyone can send a fake x-real-ip and get past the sign-in lockout, rate limiters and
# IP bans, or lock out someone else's IP.
config :${AppNameSnake}, :trust_proxy, System.get_env("TRUST_PROXY") == "true"
`;

/** Placed before phx.new's prod block, since it applies to every env */
const trustProxyBeforeProd = (appData: AppData) => (content: string) =>
  content.includes(":trust_proxy") || !content.includes(PROD)
    ? content
    : content.replace(PROD, `${trustProxyConfig(appData)}\n${PROD}`);

const inject_runtime_trust_proxy = (appData: AppData) =>
  rewrite_file(
    join(appData.UmbrellaDir, "config", "runtime.exs"),
    trustProxyBeforeProd(appData),
    "inject_runtime_trust_proxy",
  );

export { inject_runtime_trust_proxy };
