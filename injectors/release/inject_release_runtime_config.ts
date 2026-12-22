/**
 * Adds release settings to config/runtime.exs: the endpoints start with PHX_SERVER or APP_ENV=prod, component releases without the Repo or web endpoint skip DATABASE_URL and SECRET_KEY_BASE, and SECRET_KEY_BASE comes from <App>.Settings.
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

const ipv6 = (camel: string) =>
  `  maybe_ipv6 = if ${camel}.Settings.get("ECTO_IPV6") in ~w(true 1), do: [:inet6], else: []\n`;

/** Shared by every endpoint: PHX_SERVER, and always with APP_ENV=prod, where the image's env is ignored */
const servesWhen = (camel: string) =>
  `${camel}.Settings.get("PHX_SERVER") || ${camel}.Settings.prod?()`;

const phxServer = (app: string, camel: string) => `if ${servesWhen(camel)} do
  config :${app}_web, ${camel}Web.Endpoint, server: true
end

`;

const withPhxServer = (app: string, camel: string) => (content: string) =>
  content.includes(servesWhen(camel))
    ? content
    : content.replace(PROD_BLOCK, `${phxServer(app, camel)}${PROD_BLOCK}`);

const withRepoGuard = (camel: string) => (content: string) =>
  content.includes(`Code.ensure_loaded?(${camel}.Repo)`)
    ? content
    : content
        .replace(`\n${ipv6(camel)}`, "")
        .replace(
          `${PROD_BLOCK}  database_url =`,
          `${PROD_BLOCK}${ipv6(camel)}\n  # Only releases that hold the Repo need a database\n  if Code.ensure_loaded?(${camel}.Repo) do\n  database_url =`,
        )
        .replace(/(socket_options: maybe_ipv6\n)/, "$1  end\n");

const SECRET = "  # The secret key base is used";

const withEndpointGuard = (camel: string) => (content: string) =>
  content.includes(`Code.ensure_loaded?(${camel}Web.Endpoint)`)
    ? content
    : content
        .replace(
          SECRET,
          `  # Only releases that hold the web endpoint need its secret\n  if Code.ensure_loaded?(${camel}Web.Endpoint) do\n${SECRET}`,
        )
        .replace(/(\n\s*secret_key_base: secret_key_base\n)/, "$1  end\n");

/** phx.new's own check asks for an env var; Settings.fetch! says where the value belongs */
const withSecretSetting = (camel: string) => (content: string) =>
  content
    .replace(/ *# The secret key base is used[\s\S]*?\n *""" *\n\n/, "")
    .replace(
      "secret_key_base: secret_key_base",
      `secret_key_base: ${camel}.Settings.fetch!("SECRET_KEY_BASE")`,
    );

const inject_release_runtime_config = ({ UmbrellaDir, AppNameSnake, AppNameCamel }: AppData) => {
  const injections: Injection[] = [
    [
      T.REPLACE,
      /[\s\S]*/,
      (content: string) =>
        withSecretSetting(AppNameCamel)(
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

export { inject_release_runtime_config, servesWhen };
