/**
 * Adds release settings to config/runtime.exs: the endpoints start only with PHX_SERVER, component releases without the Repo or web endpoint skip DATABASE_URL and SECRET_KEY_BASE, and SECRET_KEY_BASE comes from the compiled <App>.Secrets.
 *
 * @module injectors/release/inject_release_runtime_config
 * @example
 * ```ts
 * import { inject_release_runtime_config } from "@/injectors/release/inject_release_runtime_config";
 * await inject_release_runtime_config(appData);
 * ```
 */
import { join } from "@/utils/path";
import { inject_file, Injection, InjectType as T } from "..";
import { AppData } from "@/readers/get_app_data";
import { PROD_BLOCK } from "../shared/runtime_config";

const IPV6 = `  maybe_ipv6 = if System.get_env("ECTO_IPV6") in ~w(true 1), do: [:inet6], else: []\n`;

const phxServer = (app: string, camel: string) => `if System.get_env("PHX_SERVER") do
  config :${app}_web, ${camel}Web.Endpoint, server: true
end

`;

/**
 * Releases run the endpoints only with PHX_SERVER set (the prod Dockerfiles' bin/<name> start)
 */
const withPhxServer = (app: string, camel: string) => (content: string) =>
  content.includes(`System.get_env("PHX_SERVER")`)
    ? content
    : content.replace(PROD_BLOCK, `${phxServer(app, camel)}${PROD_BLOCK}`);

/** A component release without the Repo (tree shaken out) needs no DATABASE_URL */
const withRepoGuard = (camel: string) => (content: string) =>
  content.includes(`Code.ensure_loaded?(${camel}.Repo)`)
    ? content
    : content
        .replace(`\n${IPV6}`, "")
        .replace(
          `${PROD_BLOCK}  database_url =`,
          `${PROD_BLOCK}${IPV6}\n  # Only releases that hold the Repo need a database\n  if Code.ensure_loaded?(${camel}.Repo) do\n  database_url =`,
        )
        .replace(/(socket_options: maybe_ipv6\n)/, "$1  end\n");

const SECRET = "  # The secret key base is used";

/** A component release without the web endpoint (an API, a worker) needs no SECRET_KEY_BASE */
const withEndpointGuard = (camel: string) => (content: string) =>
  content.includes(`Code.ensure_loaded?(${camel}Web.Endpoint)`)
    ? content
    : content
        .replace(
          SECRET,
          `  # Only releases that hold the web endpoint need its secret\n  if Code.ensure_loaded?(${camel}Web.Endpoint) do\n${SECRET}`,
        )
        .replace(/(\n\s*secret_key_base: secret_key_base\n)/, "$1  end\n");

/** The web endpoint's secret, compiled into <App>.Secrets: never read from the env at start */
const withCompiledSecret = (camel: string) => (content: string) =>
  content
    .replace('System.get_env("SECRET_KEY_BASE") ||', `${camel}.Secrets.env("SECRET_KEY_BASE") ||`)
    .replace(
      "environment variable SECRET_KEY_BASE is missing.",
      "SECRET_KEY_BASE was not set when this release was built (env var or Infisical at build).",
    );

const inject_release_runtime_config = ({ UmbrellaDir, AppNameSnake, AppNameCamel }: AppData) => {
  const injections: Injection[] = [
    [
      T.REPLACE,
      /[\s\S]*/,
      (content: string) =>
        withCompiledSecret(AppNameCamel)(
          withEndpointGuard(AppNameCamel)(
            withRepoGuard(AppNameCamel)(withPhxServer(AppNameSnake, AppNameCamel)(content)),
          ),
        ),
    ],
  ];
  return inject_file(
    { file: join(UmbrellaDir || "", "config/runtime.exs"), injections },
    "inject_release_runtime_config",
  );
};

export { inject_release_runtime_config };
