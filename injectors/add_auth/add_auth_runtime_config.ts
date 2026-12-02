import { join } from "@/utils/path";
import { inject_file, Injection, InjectType } from "..";
import { ApiAppData } from "@/generators/add_api";

const authRepoConfig = (app: string, camel: string) => `  auth_database_url =
    System.get_env("AUTH_DATABASE_URL") ||
      raise """
      environment variable AUTH_DATABASE_URL is missing.
      For example: ecto://USER:PASS@HOST/AUTH_DATABASE
      """

  config :${app}, ${camel}.AuthRepo,
    url: auth_database_url,
    pool_size: String.to_integer(System.get_env("AUTH_POOL_SIZE") || "10"),
    socket_options: maybe_ipv6
`;

// init guards the Repo's config (imm_release_manager: only releases holding it need a database),
// so the AuthRepo gets its own guard after it: a release can hold one Repo without the other
const guarded = (app: string, camel: string) =>
  `\n  if Code.ensure_loaded?(${camel}.AuthRepo) do\n${authRepoConfig(app, camel)}  end\n`;

const withAuthRepo = (app: string, camel: string) => (content: string) => {
  if (content.includes("AUTH_DATABASE_URL")) return content;
  const repo = `config :${app}, ${camel}\\.Repo,[\\s\\S]*?socket_options: maybe_ipv6\\n`;

  return content.includes(`Code.ensure_loaded?(${camel}.Repo)`)
    ? content.replace(new RegExp(`(${repo}\\s*end\\n)`, "m"), `$1${guarded(app, camel)}`)
    : content.replace(new RegExp(`(${repo})`, "m"), `$1\n${authRepoConfig(app, camel)}`);
};

const add_auth_runtime_config = async ({ UmbrellaDir, AppNameSnake, AppNameCamel }: ApiAppData) => {
  const file = join(UmbrellaDir, "config/runtime.exs");

  const injections: Injection[] = [
    [InjectType.REPLACE, new RegExp(`config :${AppNameSnake}, ${AppNameCamel}\\.Repo,`), withAuthRepo(AppNameSnake, AppNameCamel)],
  ];

  return inject_file({ file, injections }, "add_auth_runtime_config");
};

export { add_auth_runtime_config };
