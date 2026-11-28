import path from "path";
import { inject_file, Injection, InjectType } from "../index";
import { ApiAppData } from "../../generators/add_api";

// The web endpoint's prod block ends with its secret; each API gets its own port after it
const WEB_PROD_ENDPOINT_END = /(\n  config :\w+_web, \w+Web\.Endpoint,\n[\s\S]*?secret_key_base: secret_key_base\n)/;

// Prod port for an API, from the same env var and default as dev, so APIs never share a port
const apiRuntimeConfig = ({ AppNameSnake, ApiNameSnake, ApiNameCamel, ApiPort, ApiPortEnv }: ApiAppData) => `
  config :${AppNameSnake}_${ApiNameSnake}, ${ApiNameCamel}.Endpoint,
    http: [
      ip: {0, 0, 0, 0, 0, 0, 0, 0},
      port: String.to_integer(System.get_env("${ApiPortEnv}", "${ApiPort}"))
    ],
    secret_key_base: secret_key_base
`;

const inject_api_to_runtime_config = async (apiAppData: ApiAppData) => {
  const { UmbrellaDir, ApiNameCamel } = apiAppData;
  const file = path.join(UmbrellaDir, "config/runtime.exs");
  const injections: Injection[] = [
    [
      InjectType.REPLACE,
      WEB_PROD_ENDPOINT_END,
      (content: string) =>
        content.includes(`${ApiNameCamel}.Endpoint,`)
          ? content
          : content.replace(WEB_PROD_ENDPOINT_END, (match) => `${match}${apiRuntimeConfig(apiAppData)}`),
    ],
  ];

  return inject_file({ file, injections }, "inject_api_to_runtime_config");
};

export { inject_api_to_runtime_config };
