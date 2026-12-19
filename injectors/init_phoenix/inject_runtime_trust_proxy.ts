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
  `# Behind a load balancer that sets x-real-ip (compose.cluster.yaml), requests carry the client's own
# IP (${AppNameCamel}.Plugs.ClientIp). Never set it without one: clients could then fake their IP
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
