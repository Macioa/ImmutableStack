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
import { join } from "@/utils/path";
import { AppData } from "@/readers/get_app_data";
import { prodCorsConfig } from "@/utils/cors";
import { rewrite_file } from "../shared/whole_file";

const PROD = "if config_env() == :prod do\n";

/** Placed before phx.new's prod block, which the release injectors rewrite */
const corsBeforeProd = (app: string) => (content: string) =>
  content.includes(`config :${app}, CORSPlug`) || !content.includes(PROD)
    ? content
    : content.replace(PROD, `${prodCorsConfig(app)}\n${PROD}`);

const inject_runtime_cors = ({ UmbrellaDir, AppNameSnake }: AppData) => {
  return rewrite_file(
    join(UmbrellaDir, "config", "runtime.exs"),
    corsBeforeProd(AppNameSnake),
    "inject_runtime_cors",
  );
};

export { inject_runtime_cors };
