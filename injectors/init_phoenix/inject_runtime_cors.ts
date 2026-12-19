/**
 * Adds the prod CORS origins to config/runtime.exs: an exact list from CORS_ORIGINS (default https://app.example.com) with credentials, so the HttpOnly refresh cookie crosses origins. Lower environments keep their relaxed local list (utils/cors.ts).
 *
 * @module injectors/init_phoenix/inject_runtime_cors
 * @example
 * ```ts
 * import { inject_runtime_cors } from "@/injectors/init_phoenix/inject_runtime_cors";
 * await inject_runtime_cors(appData);
 * ```
 */
import { AppData } from "@/readers/get_app_data";
import { prodCorsConfig } from "@/utils/cors";
import { inject_before_prod } from "../shared/runtime_config";

const inject_runtime_cors = (appData: AppData) =>
  inject_before_prod(
    appData,
    {
      marker: `config :${appData.AppNameSnake}, CORSPlug`,
      block: prodCorsConfig(appData.AppNameSnake, appData.AppNameCamel),
    },
    "inject_runtime_cors",
  );

export { inject_runtime_cors };
