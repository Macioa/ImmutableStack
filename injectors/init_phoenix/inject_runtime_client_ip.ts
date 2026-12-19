/**
 * Adds the ClientIp plug's settings to config/runtime.exs: TRUSTED_PROXIES, CLIENT_IP_HEADER and CLIENT_IP_RANGES. Off until TRUSTED_PROXIES lists a proxy, as the cluster compose does.
 *
 * @module injectors/init_phoenix/inject_runtime_client_ip
 * @example
 * ```ts
 * import { inject_runtime_client_ip } from "@/injectors/init_phoenix/inject_runtime_client_ip";
 * await inject_runtime_client_ip(appData);
 * ```
 */
import { join } from "@/utils/path";
import { AppData } from "@/readers/get_app_data";
import { rewrite_file } from "../shared/whole_file";

const PROD = "if config_env() == :prod do\n";

const clientIpConfig = ({ AppNameCamel, AppNameSnake }: AppData) =>
  `# Behind proxies (compose.cluster.yaml), each client's IP comes from their header
# (${AppNameCamel}.Plugs.ClientIp). Off until TRUSTED_PROXIES lists them.
#
# !! SECURITY WARNING: IP SPOOFING !!
# A trusted proxy's header is believed. List only your own proxies, and only a header they overwrite
# or append to on every request; keep the app's own ports private, so all public traffic is forced
# through the proxy. Otherwise anyone can fake their IP and get past the sign-in lockout, rate
# limiters and IP bans, or lock out someone else's IP.
# A CDN's header (cf-connecting-ip) is safe only when nothing but the CDN can reach your proxy.
env_list = &(&1 |> System.get_env("") |> String.split([",", " "], trim: true))

config :${AppNameSnake}, :client_ip,
  trusted_proxies: env_list.("TRUSTED_PROXIES"),
  header: "CLIENT_IP_HEADER" |> System.get_env("x-real-ip") |> String.downcase(),
  client_ranges: env_list.("CLIENT_IP_RANGES")
`;

/** Placed before phx.new's prod block, since it applies to every env */
const clientIpBeforeProd = (appData: AppData) => (content: string) =>
  content.includes(":client_ip") || !content.includes(PROD)
    ? content
    : content.replace(PROD, () => `${clientIpConfig(appData)}\n${PROD}`);

const inject_runtime_client_ip = (appData: AppData) =>
  rewrite_file(
    join(appData.UmbrellaDir, "config", "runtime.exs"),
    clientIpBeforeProd(appData),
    "inject_runtime_client_ip",
  );

export { inject_runtime_client_ip };
