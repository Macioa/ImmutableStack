/**
 * Writes config/<env>/keys/<category>.exs files, each holding a key category's groups, read at boot as <GROUP>_<KEY>. Existing files are left alone.
 *
 * @module generators/init_configs/gen_keys
 * @example
 * ```ts
 * import { gen_all_env_keys } from "@/generators/init_configs/gen_keys";
 * await gen_all_env_keys(appData);
 * ```
 */
import { existsSync } from "fs";
import { generateFile } from "@/generators/index";
import { AppData } from "@/readers/get_app_data";
import { CONFIG_ENVS, ConfigEnv, envKeyFile, envKeysDir } from "@/utils/config_paths";
import { toUpperCamel } from "@/utils/string";

/** A key group: each key is the setting <GROUP>_<KEY>, e.g. email.api_key -> EMAIL_API_KEY */
type KeyGroup = { group: string; comment: string[]; keys: [string, string][] };
type KeyCategory = {
  category: string;
  title: string;
  groups: (appData: AppData, env: ConfigEnv) => KeyGroup[];
};

const keysHeader = (appName: string, env: ConfigEnv, title: string) => `import Config

# ${title} keys for the ${env} environment.
#
# Read by ${toUpperCamel(appName)}.Settings when the app starts, and named <GROUP>_<KEY> (email: [api_key: ""] is
# EMAIL_API_KEY). A value here wins over the env var of that name, which wins over Infisical; a blank
# one leaves it to them. With APP_ENV=prod this file is ignored: set the value in Infisical, or push
# it there with MIX_ENV=prod mix infisical.add_local_keys. Never commit real secrets.
# A feature whose keys are missing everywhere is switched off.
`;

const groupBlock = ({ group, comment, keys }: KeyGroup) =>
  [
    ...comment.map((line) => `    # ${line}`.trimEnd()),
    `    ${group}: [`,
    keys.map(([key, value]) => `      ${key}: ${JSON.stringify(value)}`).join(",\n"),
    `    ]`,
  ].join("\n");

const keysFile = (
  appName: string,
  env: ConfigEnv,
  category: string,
  title: string,
  groups: KeyGroup[],
) =>
  `${keysHeader(appName, env, title)}
config :${appName}, :keys,
  ${category}: [
${groups.map(groupBlock).join(",\n\n")}
  ]
`;

/** Never overwrite a keys file: it may already hold pasted secrets */
const gen_key_file = (appData: AppData, env: ConfigEnv, { category, title, groups }: KeyCategory) =>
  existsSync(envKeyFile(appData.UmbrellaDir, env, category))
    ? [envKeyFile(appData.UmbrellaDir, env, category)]
    : generateFile(
        {
          dir: envKeysDir(appData.UmbrellaDir, env),
          filename: `${category}.exs`,
          content: keysFile(appData.AppNameSnake, env, category, title, groups(appData, env)),
        },
        "gen_keys",
      );

/** Init only creates each env's empty folder; features like add_auth add their key files */
const gen_env_keys_dir = ({ UmbrellaDir }: AppData, env: ConfigEnv) =>
  generateFile(
    { dir: envKeysDir(UmbrellaDir, env), filename: ".gitkeep", content: "" },
    "gen_keys",
  );

const gen_all_env_keys = (appData: AppData) =>
  Promise.all(CONFIG_ENVS.map((env) => gen_env_keys_dir(appData, env)));

/** Writes one category's key file in every env */
const gen_category_keys = (appData: AppData, category: KeyCategory) =>
  Promise.all(CONFIG_ENVS.map((env) => gen_key_file(appData, env, category)));

export {
  gen_all_env_keys,
  gen_category_keys,
  gen_key_file,
  groupBlock,
  keysFile,
  KeyCategory,
  KeyGroup,
};
