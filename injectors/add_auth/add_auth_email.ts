/**
 * Wires email into auth: the mailer module, Mailpit for dev, email keys and the runtime and dev email config.
 *
 * @module injectors/add_auth/add_auth_email
 * @example
 * ```ts
 * import { add_auth_email } from "@/injectors/add_auth/add_auth_email";
 * add_auth_email(apiAppData);
 * ```
 */
import { join } from "@/utils/path";
import { append_once, inject_once, InjectType } from "..";
import { with_settings_block } from "../shared/runtime_config";
import { generateFile } from "@/generators/index";
import { ApiAppData } from "@/generators/add_api";
import { EMAIL_KEYS } from "@/generators/add_auth/email_providers";
import { add_auth_mailpit, MAILPIT_UI_PORT } from "@/generators/add_auth/add_auth_mailpit";
import { gen_category_keys } from "@/generators/init_configs/gen_keys";
import { ConfigEnv, envConfigFile } from "@/utils/config_paths";

const RUNTIME_MARKER = "# Email (external_service_keys/email.exs)";

const mailerModule = ({
  AppNameCamel,
  AppNameSnake,
}: ApiAppData) => `defmodule ${AppNameCamel}.Mailer do
  @moduledoc """
  Sends email. The adapter is chosen in config/runtime.exs from external_service_keys/email.exs.

  ## Examples

      import Swoosh.Email
      new() |> to("ada@example.com") |> from("app@example.com") |> subject("Hi") |> ${AppNameCamel}.Mailer.deliver()
  """
  use Swoosh.Mailer, otp_app: :${AppNameSnake}
end
`;

const add_auth_mailer = (apiAppData: ApiAppData) =>
  generateFile(
    {
      dir: join(apiAppData.LibDir, `lib/${apiAppData.AppNameSnake}`),
      filename: "mailer.ex",
      content: mailerModule(apiAppData),
    },
    "add_auth_email",
  );

/** A provider key wins in every env but test; without one dev and docker use Mailpit, prod only logs
 */
const runtimeEmail = (app: string, camel: string) => `
${RUNTIME_MARKER}: an API key switches the mailer to
# that provider. Without one, dev and docker deliver to Mailpit (:mailpit_url),
# tests keep Swoosh.Adapters.Test and prod only logs emails.
email = &${camel}.Settings.get("EMAIL_#{&1}")
mailpit_url = Application.get_env(:${app}, :mailpit_url)

cond do
  config_env() == :test ->
    :ok

  email.("API_KEY") ->
    config :${app}, ${camel}.Mailer,
      [adapter: Module.concat(Swoosh.Adapters, Macro.camelize(email.("PROVIDER") || "postmark"))] ++
        for({key, name} <- [api_key: "API_KEY", domain: "DOMAIN"], value = email.(name), do: {key, value})

    config :swoosh, :api_client, Swoosh.ApiClient.Req

  mailpit_url ->
    config :${app}, ${camel}.Mailer, adapter: Swoosh.Adapters.Mailpit, base_url: mailpit_url
    config :swoosh, :api_client, Swoosh.ApiClient.Req

  true ->
    config :${app}, ${camel}.Mailer, adapter: Swoosh.Adapters.Logger
    config :swoosh, :api_client, false
end

# enabled: whether features that need email (like email sign-in codes) are offered
config :${app}, :email,
  enabled: config_env() != :prod or !!email.("API_KEY"),
  from: {email.("FROM_NAME") || "${camel}", email.("FROM_ADDRESS") || "contact@example.com"}
`;

const add_runtime_email = ({ UmbrellaDir, AppNameSnake, AppNameCamel }: ApiAppData) =>
  inject_once(
    join(UmbrellaDir, "config", "runtime.exs"),
    RUNTIME_MARKER,
    [
      [
        InjectType.REPLACE,
        /[\s\S]*/,
        (content: string) => with_settings_block(runtimeEmail(AppNameSnake, AppNameCamel))(content),
      ],
    ],
    "add_auth_email",
  );

/** Dev: the web endpoint installs and runs Mailpit (see lib/mix/processes/mailpit.ex)
 */
const devEmail = ({ AppNameSnake, AppNameCamel }: ApiAppData) => `
# Email: without an email key, mail goes to Mailpit at http://localhost:${MAILPIT_UI_PORT}.
# The web endpoint downloads (once) and runs it in dev only.
config :${AppNameSnake}, :mailpit_url, "http://localhost:${MAILPIT_UI_PORT}"

config :${AppNameSnake}_web, ${AppNameCamel}Web.Endpoint,
  watchers: [mailpit: {${AppNameCamel}.Mailpit, :install_and_run, []}]
`;

/** Docker: Mailpit is its own compose service (docker/mailpit.dockerfile)
 */
const dockerEmail = ({ AppNameSnake }: ApiAppData) => `
# Email: without an email key, mail goes to the ${AppNameSnake}_mailpit compose service
# (inbox at http://localhost:${MAILPIT_UI_PORT}).
config :${AppNameSnake}, :mailpit_url, "http://${AppNameSnake}_mailpit:${MAILPIT_UI_PORT}"
`;

const testEmail = ({ AppNameSnake, AppNameCamel }: ApiAppData) => `
# Email: tests capture mail in the process (Swoosh.TestAssertions); nothing is sent
config :${AppNameSnake}, ${AppNameCamel}.Mailer, adapter: Swoosh.Adapters.Test
config :swoosh, :api_client, false
`;

const envBlocks: [ConfigEnv, (apiAppData: ApiAppData) => string][] = [
  ["dev", devEmail],
  ["docker", dockerEmail],
  ["test", testEmail],
];

const add_env_email = (apiAppData: ApiAppData) =>
  Promise.all(
    envBlocks.map(([env, block]) =>
      append_once(
        envConfigFile(apiAppData.UmbrellaDir, env),
        "# Email:",
        block(apiAppData),
        "add_auth_email",
      ),
    ),
  );

/** Sequential: several of these files are also edited by other add_auth injectors
 */
const add_auth_email = async (apiAppData: ApiAppData) => [
  await add_auth_mailer(apiAppData),
  await add_auth_mailpit(apiAppData),
  await gen_category_keys(apiAppData, EMAIL_KEYS),
  await add_runtime_email(apiAppData),
  await add_env_email(apiAppData),
];

export { add_auth_email };
