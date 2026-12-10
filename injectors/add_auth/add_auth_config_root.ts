/**
 * Adds the auth API's config entries to the root config.
 *
 * @module injectors/add_auth/add_auth_config_root
 * @example
 * ```ts
 * import { add_auth_config_root } from "@/injectors/add_auth/add_auth_config_root";
 * add_auth_config_root(apiAppData);
 * ```
 */
import { join } from "@/utils/path";
import { inject_file, Injection, InjectType } from "..";
import { ApiAppData } from "@/generators/add_api";
import { envConfigFile } from "@/utils/config_paths";

const add_auth_config_root = async ({
  UmbrellaDir,
  AppNameSnake,
  AppNameCamel,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) => {
  const file = join(UmbrellaDir, "config/config.exs"),
    _apiAppName = `${AppNameSnake}_auth`,
    injections: Injection[] = [
      [
        InjectType.REPLACE,
        /config :logger, :default_formatter,/,
        (content: string) =>
          content.includes("config :ithibati,")
            ? content
            : content.replace(
                /config :logger, :default_formatter,/,
                (
                  logger,
                ) => `# Recovery codes issued per batch (sign-up, OAuth sign-up, Account → Recovery codes)
config :${AppNameSnake}, recovery_code_count: 12

# Passkeys, recovery codes, invitations and revocable sessions (ithibati)
config :ithibati,
  repo: ${AppNameCamel}.AuthRepo,
  user_schema: ${ApiNameCamel}.Accounts.User,
  users_key_type: :binary_id,
  invitation_schema: ${ApiNameCamel}.Accounts.Invitation

${logger}`,
              ),
      ],
    ],
    prodOnlyOperatorMustProveFirstAccountInjections: Injection[] = [
      [
        InjectType.REPLACE,
        /[\s\S]*/,
        (content: string) =>
          content.includes("initial_claim")
            ? content
            : `${content.trimEnd()}

# The first account claims the instance (and the "invitations" tag) only with a
# passkey and the code from \`mix ${AppNameSnake}_${ApiNameSnake}.setup_code\`. Other envs: first sign-up wins.
config :ithibati, initial_claim: :operator_code
`,
      ],
      [
        InjectType.REPLACE,
        /[\s\S]*/,
        (content: string) =>
          content.includes("refresh_cookie:")
            ? content
            : `${content.trimEnd()}

# The HttpOnly refresh cookie: Secure and SameSite=Strict in prod (${ApiNameCamel}.UserAuth defaults)
config :${AppNameSnake}, ${ApiNameCamel}.UserAuth, refresh_cookie: [secure: true, same_site: "Strict"]
`,
      ],
    ];

  return Promise.all([
    inject_file({ file, injections }, "add_auth_config_root"),
    inject_file(
      {
        file: envConfigFile(UmbrellaDir, "prod"),
        injections: prodOnlyOperatorMustProveFirstAccountInjections,
      },
      "add_auth_config_root",
    ),
  ]).then((files) => files.flat());
};

export { add_auth_config_root };
