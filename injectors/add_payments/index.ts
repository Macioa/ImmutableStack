/**
 * Injectors for add_payments: billing mix deps, application, endpoint, router and the payment keys per config env.
 * mishka_installer's Mnesia folder is set in config/runtime.exs, one per node name: Mnesia ties its
 * files to the node that made them, so a named node or a release never opens another node's files.
 *
 * Webhooks arrive at /pay/webhooks/<provider>/<master account id>, signed by the provider. They
 * need the raw body, so their plug goes before Plug.Parsers. The other routes are signed in with an
 * auth token.
 *
 * @module injectors/add_payments/index
 * @example
 * ```ts
 * import { add_payments_mix_dependency, add_payments_router } from "@/injectors/add_payments";
 * add_payments_mix_dependency(paymentsAppData);
 * add_payments_router(paymentsAppData);
 * ```
 */
import { existsSync, readFileSync } from "fs";
import { mix_deps_get } from "@/runners/install";
import { join } from "@/utils/path";
import { format } from "@/utils/format";
import { generateFile } from "@/generators/index";
import { inject_file } from "@/injectors/index";
import { whole_file } from "@/injectors/shared/whole_file";
import { keysFile, KeyGroup } from "@/generators/init_configs/gen_keys";
import {
  CONFIG_ENVS,
  ConfigEnv,
  envConfigFile,
  envKeyFile,
  envKeysDir,
} from "@/utils/config_paths";
import { inject_after_settings } from "@/injectors/shared/runtime_config";
import type { PaymentsAppData } from "@/generators/add_payments";
import { edit_once } from "@/utils/edit_once";
import { AUTH_API } from "@/generators/add_payments/payments_app_data";

const MISHKA_PAY = `{:mishka_pay, "~> 0.0.4"}`;
const DEPS_START = /(defp deps do\s*\[\s*\n)/;

/**
 * mishka_pay calls Ash and Oban, which it lists as optional and the project does not install. The
 * umbrella's deps.compile alias marks those modules as known-missing, so compiling mishka_pay prints
 * no undefined-module warnings. An alias is needed because Mix resets compiler options while it loads
 * mix.exs, so a setting at the top of the file would not reach the dependency's compile
 */
const OPTIONAL_DEPS_NOT_INSTALLED = `
  @optional_deps_not_installed [
    Ash.Domain.Info,
    MishkaPay.Ash,
    MishkaPay.Ash.Resource.Info,
    Oban
  ]

  defp no_warn_optional_deps(_args),
    do: Code.put_compiler_option(:no_warn_undefined, @optional_deps_not_installed)
`;
const ALIASES_START = /(\n  defp aliases do\s*\n\s*\[\s*\n)/;
const DEPS_COMPILE_ALIAS = `      "deps.compile": [&no_warn_optional_deps/1, "deps.compile"],\n`;

const with_quiet_optional_deps = (content: string) =>
  content.includes("no_warn_optional_deps")
    ? content
    : content.replace(ALIASES_START, `${OPTIONAL_DEPS_NOT_INSTALLED}$1${DEPS_COMPILE_ALIAS}`);

const add_payments_quiet_optional_deps = ({ UmbrellaDir }: PaymentsAppData) =>
  inject_file(
    { file: join(UmbrellaDir, "mix.exs"), injections: [whole_file(with_quiet_optional_deps)] },
    "add_payments_quiet_optional_deps",
  );

const formatted = async (files: string[]) => {
  await Promise.all(files.map((file) => format(file)));
  return files;
};

/**
 * The billing app reads auth's accounts and users, and takes payments with mishka_pay. After a first
 * run imm_dep_manager holds mishka_pay in config.exs, so it is added once
 */
const add_payments_mix_dependency = async (data: PaymentsAppData) => {
  const { BillingDir, UmbrellaDir, AuthAppAtom } = data,
    file = join(BillingDir, "mix.exs"),
    authDep = `{${AuthAppAtom}, in_umbrella: true}`,
    auth = edit_once(
      file,
      authDep,
      DEPS_START,
      (m) => `${m}      ${authDep},\n`,
      "add_payments_mix_dependency",
    ),
    hasMishka = readFileSync(join(UmbrellaDir, "config", "config.exs"), "utf8").includes(
      "{:mishka_pay",
    ),
    mishka = hasMishka
      ? []
      : edit_once(
          file,
          "{:mishka_pay",
          DEPS_START,
          (m) => `${m}      ${MISHKA_PAY},\n`,
          "add_payments_mix_dependency",
        );
  await add_payments_quiet_optional_deps(data);
  if (mishka.length) await mix_deps_get(UmbrellaDir, "add_payments_mix_dependency");
  return formatted([...new Set([...auth, ...mishka])]);
};

/**
 * mishka_installer's registry (outside Mishka CMS), the keys plugin, the webhook listener and member
 * billing, before the endpoint. Each is its own edit, so a rerun adds what an earlier version lacked
 */
const add_payments_application = ({ BillingDir, BillingApp, Web }: PaymentsAppData) => {
  const file = join(BillingDir, `lib/${BillingApp}/application.ex`);
  return formatted([
    ...edit_once(
      file,
      "MishkaPay.Registry",
      new RegExp(`(\\n\\s*)(${Web}\\.Endpoint\\n)`),
      (m) =>
        m.replace(
          `${Web}.Endpoint`,
          `MishkaPay.Registry,\n        ${Web}.Payments.Keys,\n        ${Web}.Payments.WebhookListener,\n        ${Web}.Endpoint`,
        ),
      "add_payments_application",
    ),
    ...edit_once(
      file,
      `${Web}.Payments.MemberBilling`,
      new RegExp(`${Web}\\.Payments\\.WebhookListener,\\n`),
      (m) => `${m}        ${Web}.Payments.MemberBilling,\n`,
      "add_payments_application",
    ),
  ]);
};

const add_payments_endpoint = ({ BillingDir, BillingApp }: PaymentsAppData) =>
  formatted(
    edit_once(
      join(BillingDir, `lib/${BillingApp}/endpoint.ex`),
      "MishkaPay.Webhook",
      /(\n\s*)(plug\(?Plug\.Parsers)/,
      (m) =>
        m.replace(
          /plug\(?Plug\.Parsers/,
          (p) => `plug(MishkaPay.Webhook, at: "/pay/webhooks")\n\n  ${p}`,
        ),
      "add_payments_endpoint",
    ),
  );

const signedInPaymentRoutes = (Web: string) => `
  pipeline :payments_api do
    plug(:accepts, ["json"])
    plug(${AUTH_API.ApiNameCamel}.Plugs.ApiAuth)
  end

  scope "/api/payments", ${Web} do
    pipe_through(:payments_api)

    get("/providers", PaymentsJSONController, :providers)
    get("/plans", PaymentsJSONController, :plans)
    post("/plans", PaymentsJSONController, :create_plan)
    get("/entitlements", PaymentsJSONController, :entitlements)
    post("/checkout", PaymentsJSONController, :checkout)
    get("/", PaymentsJSONController, :index)
    get("/:id", PaymentsJSONController, :show)
  end
`;

const PLAN_CHANGE_ROUTES = `
    delete("/plans/:id", PaymentsJSONController, :retire_plan)
    get("/subscription", PaymentsJSONController, :subscription)
    get("/disabled_accounts", PaymentsJSONController, :disabled_accounts)
    put("/subscription", PaymentsJSONController, :switch_plan)
    delete("/subscription", PaymentsJSONController, :cancel)
    post("/subscription/preview", PaymentsJSONController, :preview_switch)
    post("/subscription/resume", PaymentsJSONController, :resume)`;

/** Plan changes go above "/:id", which would answer them, also in a router made before they existed */
const add_payments_router = ({ BillingDir, BillingApp, Web }: PaymentsAppData) => {
  const file = join(BillingDir, `lib/${BillingApp}/router.ex`);
  return formatted([
    ...edit_once(
      file,
      "PaymentsJSONController",
      /(\n\s*if Application\.compile_env\(:\w+, :dev_routes\) do)/,
      (m) => `${signedInPaymentRoutes(Web)}${m}`,
      "add_payments_router",
    ),
    ...edit_once(
      file,
      ":switch_plan",
      /\n\s*get\(?\s*"\/", PaymentsJSONController, :index\)?/,
      (m) => `${PLAN_CHANGE_ROUTES}${m}`,
      "add_payments_router",
    ),
  ]);
};

const ROOT_CONFIG = `
# Payments (immutable -add_payments): mishka_pay's providers
config :mishka_pay, providers: [MishkaPay.Providers.Stripe, MishkaPay.Providers.PayPal]

# mishka_pay's money library: exchange rates are not used
config :ex_money, auto_start_exchange_rate_service: false

config :mishka_installer, MishkaInstaller.MnesiaRepo,
  essential: [MishkaInstaller.Event.Event, MishkaInstaller.Installer.Installer]
`;

const memberLimitConfig = ({ AuthAppAtom, Web }: PaymentsAppData) => `
# Accounts take no more members than their plan allows: the auth app asks the billing app
config ${AuthAppAtom}, :member_limit, {${Web}.Payments.Limits, :allow_member}
`;

const ENV_CONFIG_IMPORT =
  /(\n# Import environment specific config)|(\nimport_config "#\{config_env\(\)\}\/config.exs")/;

const add_payments_config = (data: PaymentsAppData) => {
  const file = join(data.UmbrellaDir, "config", "config.exs"),
    addOnce = (marker: string, block: string) =>
      edit_once(file, marker, ENV_CONFIG_IMPORT, (m) => `${block}${m}`, "add_payments_config");
  return formatted([
    ...addOnce("config :mishka_pay", ROOT_CONFIG),
    ...addOnce(":member_limit", memberLimitConfig(data)),
  ]);
};

const RUNTIME_MNESIA = `
mnesia_dir_for_this_node = Path.expand("../.mnesia/#{config_env()}/#{node()}", __DIR__)
config :mishka_installer, MishkaInstaller.MnesiaRepo, mnesia_dir: mnesia_dir_for_this_node
`;

const add_payments_runtime_config = ({ UmbrellaDir }: PaymentsAppData) =>
  formatted(
    edit_once(
      join(UmbrellaDir, "config", "runtime.exs"),
      "MishkaInstaller.MnesiaRepo",
      /(import Config\n)/,
      (m) => `${m}${RUNTIME_MNESIA}`,
      "add_payments_runtime_config",
    ),
  );

/**
 * Tests charge nothing: the Fake gateway, and mishka_pay's HTTP client stubbed if anything reaches
 * it. Member billing would use the database outside a test's sandbox, so it is off. Auth's tests run
 * without the billing database, so there is no member limit
 */
const add_payments_test_config = ({
  UmbrellaDir,
  BillingApp,
  Web,
  AuthAppAtom,
}: PaymentsAppData) => {
  const file = envConfigFile(UmbrellaDir, "test");
  return formatted([
    ...edit_once(
      file,
      ":payments_gateway",
      /(import Config\n)/,
      (m) =>
        `${m}\n# Payments run on the Fake gateway in tests: no keys, no network\nconfig :${BillingApp}, :payments_gateway, ${Web}.Payments.Gateway.Fake\nconfig :mishka_pay, req_options: [plug: {Req.Test, MishkaPay.Client}]\n`,
      "add_payments_test_config",
    ),
    ...edit_once(
      file,
      ":member_billing",
      /\nconfig :\w+, :payments_gateway, .*\n/,
      (m) => `${m}config :${BillingApp}, :member_billing, false\n`,
      "add_payments_test_config",
    ),
    ...edit_once(
      file,
      ":member_limit",
      /\nconfig :\w+, :member_billing, .*\n/,
      (m) => `${m}config ${AuthAppAtom}, :member_limit, nil\n`,
      "add_payments_test_config",
    ),
  ]);
};

const PAYMENT_GROUPS: KeyGroup[] = [
  {
    group: "stripe",
    comment: [
      "Stripe: https://dashboard.stripe.com/apikeys (sk_test_ keys in every environment but prod)",
      "Webhook endpoint: <billing host>/pay/webhooks/stripe/<master account id>; its signing secret is webhook_secret",
    ],
    keys: [
      ["secret_key", ""],
      ["publishable_key", ""],
      ["webhook_secret", ""],
    ],
  },
  {
    group: "paypal",
    comment: [
      "PayPal: https://developer.paypal.com/dashboard/applications (sandbox app outside prod)",
      'Webhook: <billing host>/pay/webhooks/paypal/<master account id>; webhook_id is its WH- id; live: "true" for live mode',
    ],
    keys: [
      ["client_id", ""],
      ["secret", ""],
      ["webhook_id", ""],
      ["live", ""],
    ],
  },
];

/** Never overwrite a keys file: it may already hold pasted secrets
 */
const add_payments_env_keys = ({ UmbrellaDir, AppNameSnake }: PaymentsAppData, env: ConfigEnv) =>
  existsSync(envKeyFile(UmbrellaDir, env, "payments"))
    ? [envKeyFile(UmbrellaDir, env, "payments")]
    : generateFile(
        {
          dir: envKeysDir(UmbrellaDir, env),
          filename: "payments.exs",
          content: keysFile(AppNameSnake, env, "payments", "Payments", PAYMENT_GROUPS),
        },
        "add_payments_keys",
      );

const RUNTIME_MARKER = "# Payments (external_service_keys/payments.exs)";

/** Elixir's [stripe: [:secret_key, ...], ...], the settings the gateway reads */
const paymentGroups = PAYMENT_GROUPS.map(
  ({ group, keys }) => `${group}: [${keys.map(([key]) => `:${key}`).join(", ")}]`,
).join(", ");

const runtimePayments = ({ BillingApp, AppNameCamel }: PaymentsAppData) => `
${RUNTIME_MARKER}: a provider takes payments once its secret resolves
config :${BillingApp}, payments: ${AppNameCamel}.Settings.groups(${paymentGroups})
`;

const add_payments_runtime_keys = (data: PaymentsAppData) =>
  formatted(
    inject_after_settings(
      data,
      { marker: RUNTIME_MARKER, block: runtimePayments(data) },
      "add_payments_runtime_keys",
    ),
  );

const add_payments_keys = async (data: PaymentsAppData) => [
  ...(await Promise.all(CONFIG_ENVS.map((env) => add_payments_env_keys(data, env)))).flat(),
  ...(await add_payments_runtime_keys(data)),
];

/** The example data loads with the billing database's seeds
 */
const add_payments_seeds = ({ SeedsFile, Web }: PaymentsAppData) =>
  existsSync(SeedsFile)
    ? edit_once(
        SeedsFile,
        "Payments.Seeds",
        /\s*$/,
        () =>
          `\n\n# Example billing at $0.50: plans, a demo account tree, subscriptions, purchases and payments (immutable -add_payments)\nif Code.ensure_loaded?(${Web}.Payments.Seeds), do: ${Web}.Payments.Seeds.run()\n`,
        "add_payments_seeds",
      )
    : [];

/** mishka_installer keeps its plugin registry in .mnesia/<env>
 */
const append_mnesia_ignore = (file: string) =>
  edit_once(
    file,
    ".mnesia",
    /[\s\S]*/,
    (content) =>
      `${content.trimEnd()}\n\n# mishka_installer's plugin registry (immutable -add_payments)\n/.mnesia/\n`,
    "add_payments_gitignore",
  );

const add_payments_gitignore = ({ UmbrellaDir }: PaymentsAppData) => {
  const file = join(UmbrellaDir, ".gitignore");
  if (!existsSync(file)) return [];
  return append_mnesia_ignore(file);
};

export {
  add_payments_mix_dependency,
  add_payments_application,
  add_payments_endpoint,
  add_payments_router,
  add_payments_config,
  add_payments_runtime_config,
  add_payments_test_config,
  add_payments_keys,
  add_payments_seeds,
  add_payments_gitignore,
};
