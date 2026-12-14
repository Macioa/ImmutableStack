/**
 * Adds the account settings to every env config, once per file: how deep accounts nest, and whether
 * sign-up creates a personal account.
 *
 * @module injectors/add_auth/add_auth_accounts_config
 * @example
 * ```ts
 * import { add_auth_accounts_config } from "@/injectors/add_auth/add_auth_accounts_config";
 * await add_auth_accounts_config(apiAppData);
 * ```
 */
import { ApiAppData } from "@/generators/add_api";
import { CONFIG_ENVS, envConfigFile } from "@/utils/config_paths";
import { edit_once_if_exists } from "../shared/whole_file";

const accountsConfig = (AppNameSnake: string) => `
# Accounts nest at most this many levels deep
config :${AppNameSnake}, account_max_depth: 10

# When true, every new user gets a personal top-level account at sign-up
config :${AppNameSnake}, auto_create_account: true
`;

const add_auth_accounts_config = ({ UmbrellaDir, AppNameSnake }: ApiAppData) =>
  Promise.all(
    CONFIG_ENVS.map((env) =>
      edit_once_if_exists(
        envConfigFile(UmbrellaDir, env),
        "account_max_depth:",
        (content) => `${content.trimEnd()}\n${accountsConfig(AppNameSnake)}`,
        "add_auth_accounts_config",
      ),
    ),
  );

export { add_auth_accounts_config };
