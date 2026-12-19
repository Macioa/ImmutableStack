/**
 * Adds the ClientIp plug's settings to config/runtime.exs, built by <App>.ClientIpEnv from the container's env, connections/proxies.exs or Infisical, and in prod the cloud platform's own proxies. Off until a proxy is trusted.
 * The IP spoofing warning lives in the docs of <App>.Plugs.ClientIp and <App>.ClientIpEnv; the config files point there.
 *
 * @module injectors/init_phoenix/inject_runtime_client_ip
 * @example
 * ```ts
 * import { inject_runtime_client_ip } from "@/injectors/init_phoenix/inject_runtime_client_ip";
 * await inject_runtime_client_ip(appData);
 * ```
 */
import { AppData } from "@/readers/get_app_data";
import { inject_before_prod } from "../shared/runtime_config";

const clientIpConfig = ({ AppNameCamel, AppNameSnake }: AppData) =>
  `# SECURITY WARNING: IP spoofing. Read ${AppNameCamel}.Plugs.ClientIp and ${AppNameCamel}.ClientIpEnv before changing this.
client_ip =
  ${AppNameCamel}.ClientIpEnv.config(System.get_env(), connection_env,
    detect_platform: config_env() == :prod
  )

if config_env() != :test and client_ip[:trusted_proxies] != [],
  do: IO.puts(:stderr, ${AppNameCamel}.ClientIpEnv.notice(client_ip))

config :${AppNameSnake}, :client_ip, client_ip
`;

const inject_runtime_client_ip = (appData: AppData) =>
  inject_before_prod(
    appData,
    { marker: ":client_ip", block: clientIpConfig(appData) },
    "inject_runtime_client_ip",
  );

export { inject_runtime_client_ip };
