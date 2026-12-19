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
 * const prod = prodCorsConfig("my_app", "MyApp");
 * ```
 */
const EXPO_PORT = 8081;

const PROD_ORIGIN = "https://app.example.com";

/**
 * Credentialed browser requests require explicit origins, so dev allows local UI and node ports,
 * the web endpoint's PORT when a project runs on another port, and any CORS_ORIGINS (comma-separated).
 */
const devCorsConfig = (app: string, { mobile = false }: { mobile?: boolean } = {}) =>
  `config :${app}, CORSPlug,
  origin: for(host <- ["localhost", "127.0.0.1"], port <- Enum.uniq([String.to_integer(System.get_env("PORT", "4000")), 4000, 4100, 4200, 4300${mobile ? `, ${EXPO_PORT}` : ""} | Enum.to_list(5173..5183)]), do: "http://#{host}:#{port}") ++ String.split(System.get_env("CORS_ORIGINS", ""), ",", trim: true),
  credentials: true`;

/** Prod (config/runtime.exs): only the UI origins named in CORS_ORIGINS */
const prodCorsConfig = (app: string, camel: string) => `if config_env() == :prod do
  # Credentialed requests (the refresh cookie) need exact origins, never "*".
  # Set CORS_ORIGINS to a comma-separated list of the UI origins.
  config :${app}, CORSPlug,
    origin: "CORS_ORIGINS" |> System.get_env("${PROD_ORIGIN}") |> ${camel}.Utils.Env.list(),
    credentials: true
end
`;

export { devCorsConfig, prodCorsConfig, EXPO_PORT, PROD_ORIGIN };
