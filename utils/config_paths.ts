/**
 * Paths of the per-env config files: config/<env>/config.exs, external service keys in config/<env>/external_service_keys/<category>.exs and connections (Infisical, databases, cluster) in config/<env>/connections/<type>.exs.
 *
 * @module utils/config_paths
 * @example
 * ```ts
 * import { CONFIG_ENVS, envConfigFile } from "@/utils/config_paths";
 * const files = CONFIG_ENVS.map((env) => envConfigFile(appData.UmbrellaDir, env));
 * ```
 */
import { existsSync } from "fs";
import { join } from "@/utils/path";

/**
 * Each Mix env keeps its settings in config/<env>/config.exs, external service keys in
 * config/<env>/external_service_keys/<category>.exs and connections (Infisical, databases, cluster)
 * in config/<env>/connections/<type>.exs
 */
const CONFIG_ENVS = ["dev", "test", "prod", "docker"] as const;
type ConfigEnv = (typeof CONFIG_ENVS)[number];

const envConfigDir = (umbrellaDir: string, env: ConfigEnv) =>
  join(umbrellaDir || ".", "config", env);
const envConfigFile = (umbrellaDir: string, env: ConfigEnv) =>
  join(envConfigDir(umbrellaDir, env), "config.exs");
/** The env's config file, or prod's when the env has none: releases are built with MIX_ENV=prod */
const releaseConfigFile = (umbrellaDir: string, env: string) => {
  const own = envConfigFile(umbrellaDir, env as ConfigEnv);
  return existsSync(own) ? own : envConfigFile(umbrellaDir, "prod");
};
const envKeysDir = (umbrellaDir: string, env: ConfigEnv) =>
  join(envConfigDir(umbrellaDir, env), "external_service_keys");
const envKeyFile = (umbrellaDir: string, env: ConfigEnv, category: string) =>
  join(envKeysDir(umbrellaDir, env), `${category}.exs`);
const envConnectionsDir = (umbrellaDir: string, env: ConfigEnv) =>
  join(envConfigDir(umbrellaDir, env), "connections");
const envConnectionFile = (umbrellaDir: string, env: ConfigEnv, type: string) =>
  join(envConnectionsDir(umbrellaDir, env), `${type}.exs`);

export {
  CONFIG_ENVS,
  ConfigEnv,
  envConfigDir,
  envConfigFile,
  releaseConfigFile,
  envKeysDir,
  envKeyFile,
  envConnectionsDir,
  envConnectionFile,
};
