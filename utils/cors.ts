/**
 * CORSPlug config per environment. Credentialed browser requests (the HttpOnly refresh cookie) need explicit origins, never "*".
 * Lower envs (dev, docker, test) are relaxed: local UI and node ports, Expo's 8081 with a mobile app, plus any CORS_ORIGINS.
 * Prod is strict: only CORS_ORIGINS, defaulting to https://app.example.com.
 *
 * @module utils/cors
 * @example
 * ```ts
 * import { devCorsConfig } from "@/utils/cors";
 * const config = devCorsConfig("my_app_web", { mobile: true });
 * const runtime = runtimeCorsConfig("my_app", "MyApp");
 * ```
 */
const EXPO_PORT = 8081;

const PROD_ORIGIN = "https://app.example.com";

/**
 * Credentialed browser requests require explicit origins, so dev allows local UI and node ports.
 * runtimeCorsConfig adds the web endpoint's PORT and any CORS_ORIGINS.
 */
const devCorsConfig = (app: string, { mobile = false }: { mobile?: boolean } = {}) =>
  `config :${app}, CORSPlug,
  origin: for(host <- ["localhost", "127.0.0.1"], port <- [4000, 4100, 4200, 4300${mobile ? `, ${EXPO_PORT}` : ""} | Enum.to_list(5173..5183)], do: "http://#{host}:#{port}"),
  credentials: true`;

/** Every env (config/runtime.exs), once <App>.Settings is loaded */
const runtimeCorsConfig = (
  app: string,
  camel: string,
) => `# Credentialed requests (the refresh cookie) need exact origins, never "*". A prod build allows only
# CORS_ORIGINS (comma-separated); others add them, and the web port, to config/<env>/config.exs's
cors_origins = "CORS_ORIGINS" |> ${camel}.Settings.get("") |> ${camel}.Utils.Env.list()
web_port = ${camel}.Settings.get("PORT", "4000")

config :${app}, CORSPlug,
  credentials: true,
  origin:
    if(config_env() == :prod,
      do: if(cors_origins == [], do: ["${PROD_ORIGIN}"], else: cors_origins),
      else:
        Enum.uniq(
          List.wrap(Application.get_env(:${app}, CORSPlug)[:origin]) ++
            ["http://localhost:#{web_port}", "http://127.0.0.1:#{web_port}"] ++ cors_origins
        )
    )
`;

export { devCorsConfig, runtimeCorsConfig, EXPO_PORT, PROD_ORIGIN };
