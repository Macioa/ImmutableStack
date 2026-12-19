/**
 * Adds the ClientIp plug's settings to config/runtime.exs, built by <App>.ClientIpEnv from the container's env, connections/proxies.exs or Infisical, and in prod the cloud platform's own proxies. Off until a proxy is trusted.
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
  `# Behind proxies (compose.cluster.yaml, Cloud Run, Container Apps), each client's IP comes from their
# header (${AppNameCamel}.Plugs.ClientIp). Set your own in config/<env>/connections/proxies.exs or
# Infisical. The container's env vars win over those: ${AppNameCamel}.ClientIpEnv says how they combine.
#
# !! SECURITY WARNING: IP SPOOFING !!
# A trusted proxy's header is believed. List only your own proxies, and only a header they overwrite
# or append to on every request; keep the app's own ports private, so all public traffic is forced
# through the proxy. Otherwise anyone can fake their IP and get past the sign-in lockout, rate
# limiters and IP bans, or lock out someone else's IP.
# A CDN's header (cf-connecting-ip) is safe only when nothing but the CDN can reach your proxy.
client_ip =
  ${AppNameCamel}.ClientIpEnv.config(System.get_env(), connection_env,
    detect_platform: config_env() == :prod
  )

if config_env() != :test and client_ip[:trusted_proxies] != [],
  do: IO.puts(:stderr, ${AppNameCamel}.ClientIpEnv.notice(client_ip))

config :${AppNameSnake}, :client_ip, client_ip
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
