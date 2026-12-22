/**
 * Adds the CORS origins to config/runtime.exs, with credentials so the HttpOnly refresh cookie crosses origins: in prod exactly CORS_ORIGINS (default https://app.example.com), elsewhere the env's relaxed local list plus the web port and CORS_ORIGINS (utils/cors.ts).
 *
 * @module injectors/init_phoenix/inject_runtime_cors
 * @example
 * ```ts
 * import { inject_runtime_cors } from "@/injectors/init_phoenix/inject_runtime_cors";
 * await inject_runtime_cors(appData);
 * ```
 */
import { AppData } from "@/readers/get_app_data";
import { runtimeCorsConfig } from "@/utils/cors";
import { inject_before_prod } from "../shared/runtime_config";

const inject_runtime_cors = (appData: AppData) =>
  inject_before_prod(
    appData,
    {
      marker: `config :${appData.AppNameSnake}, CORSPlug`,
      block: runtimeCorsConfig(appData.AppNameSnake, appData.AppNameCamel),
    },
    "inject_runtime_cors",
  );

export { inject_runtime_cors };
