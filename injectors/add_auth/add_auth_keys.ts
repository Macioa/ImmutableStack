/**
 * Writes the OAuth provider keys and redirect URIs for every config env, with a privacy table intro.
 *
 * @module injectors/add_auth/add_auth_keys
 * @example
 * ```ts
 * import { add_auth_keys } from "@/injectors/add_auth/add_auth_keys";
 * add_auth_keys(apiAppData);
 * ```
 */
import { existsSync } from "fs";
import { join } from "@/utils/path";
import { inject_file, InjectType } from "..";
import { generateFile } from "@/generators/index";
import { ApiAppData } from "@/generators/add_api";
import {
  OAUTH_PROVIDERS,
  OAuthProvider,
  OAuthStep,
  PrivacyRating,
} from "@/generators/add_auth/oauth_providers";
import { keysFile, KeyGroup } from "@/generators/init_configs/gen_keys";
import { CONFIG_ENVS, ConfigEnv, envKeyFile, envKeysDir } from "@/utils/config_paths";

const RUNTIME_MARKER = "# OAuth sign in (external_service_keys/oauth.exs)";

/** Docker's auth endpoint always listens on 4001 (add_auth_docker_config); dev uses the resolved ApiPort */
const DOCKER_AUTH_PORT = 4001;

const redirectBase = (env: ConfigEnv, port: number) => {
  switch (env) {
    case "prod":
      return "https://<your auth host>";
    case "docker":
      return `http://localhost:${DOCKER_AUTH_PORT}`;
    default:
      return `http://localhost:${port}`;
  }
};

const redirectUri = (base: string, key: string) => `${base}/oauth/${key}/callback`;

/** Comment lines for one step: numbered first line, continuation lines, link, then the redirect URI if needed */
const stepLines =
  (base: string, key: string) =>
  ({ text, url, redirect }: OAuthStep, i: number) => {
    const [first, ...rest] = text.split("\n");
    return [
      `  ${i + 1}. ${first}`,
      ...rest.map((line) => `     ${line}`),
      `     ${url}`,
      ...(redirect ? [`     Redirect URI: ${redirectUri(base, key)}`] : []),
    ];
  };

const providerGroup =
  (base: string) =>
  ({ key, label, purpose, steps }: OAuthProvider): KeyGroup => ({
    group: key,
    comment: [`${label}: ${purpose}`, ...steps.flatMap(stepLines(base, key))],
    keys: [
      ["client_id", ""],
      ["client_secret", ""],
    ],
  });

const RATING_LABELS: Record<PrivacyRating, string> = { good: "Good", warn: "Caution", bad: "Poor" };

const TABLE_HEADER = ["Provider", "Privacy", "Shares with this app", "Main concern"];

const privacyRow = ({ label, privacy }: OAuthProvider) => {
  const { rating, shares, concerns } = privacy;
  return [label, RATING_LABELS[rating], shares, concerns[0]];
};

const padRow = (widths: number[]) => (cells: string[]) =>
  `# | ${cells.map((cell, i) => cell.padEnd(widths[i])).join(" | ")} |`;

/** Aligned comment table of what each provider shares and its main privacy concern */
const privacyTable = (providers: OAuthProvider[]) => {
  const rows = [TABLE_HEADER, ...providers.map(privacyRow)],
    widths = TABLE_HEADER.map((_, i) => Math.max(...rows.map((row) => row[i].length))),
    rule = `# |${widths.map((w) => "-".repeat(w + 2)).join("|")}|`,
    [header, ...body] = rows.map(padRow(widths));
  return [header, rule, ...body].join("\n");
};

const oauthIntro = (base: string) => `
# Each provider's button only shows once both its client ID and secret are set.
# Register this redirect URI with every provider you enable:
#   ${redirectUri(base, "<provider>")}
#
# Provider privacy (Good: sign-in basics only; Caution: extra data or tracking;
# Poor: ad tracking or wider access than sign in needs):
${privacyTable(OAUTH_PROVIDERS)}
`;

const oauthContent = (AppNameSnake: string, env: ConfigEnv, base: string) =>
  keysFile(
    AppNameSnake,
    env,
    "oauth",
    "OAuth sign in",
    OAUTH_PROVIDERS.map(providerGroup(base)),
  ).replace(/\nconfig :/, `${oauthIntro(base)}\nconfig :`);

/** Never overwrite a keys file: it may already hold pasted secrets */
const add_auth_oauth_keys = ({ UmbrellaDir, AppNameSnake, ApiPort }: ApiAppData, env: ConfigEnv) =>
  existsSync(envKeyFile(UmbrellaDir, env, "oauth"))
    ? [envKeyFile(UmbrellaDir, env, "oauth")]
    : generateFile(
        {
          dir: envKeysDir(UmbrellaDir, env),
          filename: "oauth.exs",
          content: oauthContent(AppNameSnake, env, redirectBase(env, ApiPort || 4001)),
        },
        "add_auth_keys",
      );

/** runtime.exs: hand the resolved provider keys to the auth app */
const runtimeKeys = (apiAppName: string) => `
${RUNTIME_MARKER}: a provider shows once its client ID and secret resolve
config :${apiAppName}, oauth: keys.(:oauth)
`;

const add_auth_runtime_keys = ({ UmbrellaDir, AuthApp }: ApiAppData) =>
  inject_file(
    {
      file: join(UmbrellaDir, "config", "runtime.exs"),
      injections: [
        [
          InjectType.REPLACE,
          /[\s\S]*/,
          (content: string) =>
            content.includes(RUNTIME_MARKER)
              ? content
              : content.replace(/(_ = \{key, keys[^}]*\}\n)/, `$1${runtimeKeys(AuthApp)}`),
        ],
      ],
    },
    "add_auth_keys",
  );

const API_TOKEN_MARKER = "# API access tokens (external_service_keys/api_token.exs)";

const apiTokenGroup = (env: ConfigEnv): KeyGroup => ({
  group: "api_token",
  comment: [
    "Signs the short-lived PASETO access tokens API nodes accept.",
    "32 random bytes in url-safe base64, for example:",
    "  elixir -e 'IO.puts(Base.url_encode64(:crypto.strong_rand_bytes(32), padding: false))'",
    "Changing it signs everyone out of API nodes until they refresh their access token.",
    env === "prod"
      ? "Required in prod: the release will not start without it."
      : "Left blank, a fixed development seed is used.",
  ],
  keys: [["signing_seed", ""]],
});

/** Never overwrite a keys file: it may already hold pasted secrets */
const add_auth_api_token_keys = ({ UmbrellaDir, AppNameSnake }: ApiAppData, env: ConfigEnv) =>
  existsSync(envKeyFile(UmbrellaDir, env, "api_token"))
    ? [envKeyFile(UmbrellaDir, env, "api_token")]
    : generateFile(
        {
          dir: envKeysDir(UmbrellaDir, env),
          filename: "api_token.exs",
          content: keysFile(AppNameSnake, env, "api_token", "API access token", [
            apiTokenGroup(env),
          ]),
        },
        "add_auth_keys",
      );

/** runtime.exs: the signing seed for ApiToken; outside prod a blank seed falls back to a fixed one */
const runtimeApiToken = ({ AppNameSnake, AuthAppAtom, ApiNameCamel }: ApiAppData) => `
${API_TOKEN_MARKER}: prod needs its own signing seed
api_token_seed =
  key.(:api_token, :api_token, :signing_seed) ||
    (config_env() != :prod &&
       Base.url_encode64(:crypto.hash(:sha256, "${AppNameSnake} development api token seed"), padding: false)) ||
    raise("API_TOKEN_SIGNING_SEED is missing: set it in Infisical or config/prod/external_service_keys/api_token.exs")

config ${AuthAppAtom}, ${ApiNameCamel}.Accounts.ApiToken, seed: api_token_seed, ttl: 900
`;

const add_auth_runtime_api_token = (apiAppData: ApiAppData) =>
  inject_file(
    {
      file: join(apiAppData.UmbrellaDir, "config", "runtime.exs"),
      injections: [
        [
          InjectType.REPLACE,
          /[\s\S]*/,
          (content: string) =>
            content.includes(API_TOKEN_MARKER)
              ? content
              : content.replace(/(_ = \{key, keys[^}]*\}\n)/, `$1${runtimeApiToken(apiAppData)}`),
        ],
      ],
    },
    "add_auth_keys",
  );

/** Sequential: both runtime.exs injections rewrite the whole file */
const add_auth_keys = async (apiAppData: ApiAppData) => [
  ...(await Promise.all(
    CONFIG_ENVS.flatMap((env) => [
      add_auth_oauth_keys(apiAppData, env),
      add_auth_api_token_keys(apiAppData, env),
    ]),
  )),
  await add_auth_runtime_keys(apiAppData),
  await add_auth_runtime_api_token(apiAppData),
];

export { add_auth_keys };
