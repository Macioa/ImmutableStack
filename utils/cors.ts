/**
 * Dev CORSPlug config for a web app. Credentialed browser requests need explicit origins, so dev allows local UI and node ports, plus Expo's 8081 when the project has a mobile app (the react-native-web preview sends a preflight).
 *
 * @module utils/cors
 * @example
 * ```ts
 * import { devCorsConfig } from "@/utils/cors";
 * const config = devCorsConfig("my_app_web", { mobile: true });
 * ```
 */
const EXPO_PORT = 8081;

// Credentialed browser requests require explicit origins, so dev allows only local UI and node ports,
// plus the web endpoint's PORT when a project runs on another port.
const devCorsConfig = (app: string, { mobile = false }: { mobile?: boolean } = {}) =>
  `config :${app}, CORSPlug,
  origin: for(host <- ["localhost", "127.0.0.1"], port <- Enum.uniq([String.to_integer(System.get_env("PORT", "4000")), 4000, 4100, 4200${mobile ? `, ${EXPO_PORT}` : ""} | Enum.to_list(5173..5183)]), do: "http://#{host}:#{port}")`;

export { devCorsConfig, EXPO_PORT };
