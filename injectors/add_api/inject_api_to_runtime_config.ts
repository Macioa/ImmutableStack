/**
 * Adds a new API's runtime server switch after the web endpoint's PHX_SERVER block in runtime config.
 *
 * @module injectors/add_api/inject_api_to_runtime_config
 * @example
 * ```ts
 * import { inject_api_to_runtime_config } from "@/injectors/add_api/inject_api_to_runtime_config";
 * inject_api_to_runtime_config(apiAppData);
 * ```
 */
import path from "path";
import { inject_file, Injection, InjectType } from "../index";
import { servesWhen } from "@/injectors/release/inject_release_runtime_config";
import { releaseHolds, secretKeyBase } from "@/injectors/shared/runtime_config";
import { ApiAppData } from "../../generators/add_api";

/** The web endpoint's server switch; each API's runtime config follows it */
const WEB_SERVER_SWITCH =
  /(\nif [^\n]*"PHX_SERVER"[^\n]* do\n  config :\w+_web, \w+Web\.Endpoint, server: true\nend\n)/;

/**
 * Outside the web endpoint's prod block, so a release of the API alone configures itself:
 * its port from the same setting and default as dev, served as web is, its own secret in prod,
 * which a release without the API (a worker, a queue) does not have.
 * In prod it binds IPv6 on every interface, as the web endpoint does; dev keeps its own IPv4 bind
 */
const apiRuntimeConfig = ({
  AppNameSnake,
  AppNameCamel,
  ApiNameSnake,
  ApiNameCamel,
  ApiPort,
  ApiPortEnv,
}: ApiAppData) => {
  const app = `${AppNameSnake}_${ApiNameSnake}`,
    endpoint = `${ApiNameCamel}.Endpoint`;
  return `
# ${ApiNameSnake} endpoint (immutable -add_api): its own port, whether it runs alone or with web
config :${app}, ${endpoint},
  http: [port: String.to_integer(${AppNameCamel}.Settings.get("${ApiPortEnv}", "${ApiPort}"))]

if config_env() == :prod, do: config(:${app}, ${endpoint}, http: [ip: {0, 0, 0, 0, 0, 0, 0, 0}])

if ${servesWhen(AppNameCamel)}, do: config(:${app}, ${endpoint}, server: true)
if config_env() == :prod and ${releaseHolds(endpoint)}, do: config(:${app}, ${endpoint}, ${secretKeyBase(AppNameCamel)})
`;
};

const inject_api_to_runtime_config = async (apiAppData: ApiAppData) => {
  const { UmbrellaDir, ApiNameCamel } = apiAppData,
    file = path.join(UmbrellaDir, "config/runtime.exs"),
    injections: Injection[] = [
      [
        InjectType.REPLACE,
        /[\s\S]*/,
        (content: string) =>
          content.includes(`${ApiNameCamel}.Endpoint,`)
            ? content
            : content.replace(
                WEB_SERVER_SWITCH,
                (match) => `${match}${apiRuntimeConfig(apiAppData)}`,
              ),
      ],
    ];

  return inject_file({ file, injections }, "inject_api_to_runtime_config");
};

export { inject_api_to_runtime_config };
