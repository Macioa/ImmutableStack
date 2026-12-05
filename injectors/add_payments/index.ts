import { existsSync, readFileSync, writeFileSync } from "fs";
import { join } from "@/utils/path";
import { execute } from "@/runners";
import { format } from "@/utils/format";
import { generateFile } from "@/generators/index";
import { keysFile, KeyGroup } from "@/generators/init_configs/gen_keys";
import { CONFIG_ENVS, ConfigEnv, envConfigFile, envKeyFile, envKeysDir } from "@/utils/config_paths";
import type { PaymentsAppData } from "@/generators/add_payments";

const MISHKA_PAY = `{:mishka_pay, "~> 0.0.4"}`;

// Edits a file once: skipped when the marker is there already. Throws when the anchor is missing,
// so a project that moved its code is reported instead of silently left without payments
const edit = (file: string, marker: string, anchor: RegExp, replace: (match: string) => string, caller: string) => {
  const content = readFileSync(file, "utf8");
  if (content.includes(marker)) return [];
  if (!anchor.test(content)) throw new Error(`${caller}: could not find ${anchor} in ${file}`);
  writeFileSync(file, content.replace(anchor, replace), "utf8");
  return [file];
};

const formatted = async (files: string[]) => {
  await Promise.all(files.map((file) => format(file)));
  return files;
};

// mishka_pay on the auth app, then one deps.get. After a first run imm_dep_manager holds it in config.exs
const add_payments_mix_dependency = async ({ AuthDir, UmbrellaDir }: PaymentsAppData) => {
  const file = join(AuthDir, "mix.exs");
  if (readFileSync(join(UmbrellaDir, "config", "config.exs"), "utf8").includes("{:mishka_pay")) return [];
  const files = edit(file, "{:mishka_pay", /(defp deps do\s*\[\s*\n)/, (m) => `${m}      ${MISHKA_PAY},\n`, "add_payments_mix_dependency");
  if (files.length) await execute({ command: "mix deps.get", dir: UmbrellaDir }, "add_payments_mix_dependency");
  return formatted(files);
};

// mishka_installer's registry (outside Mishka CMS), the keys plugin and the webhook listener, before the endpoint
const add_payments_application = ({ AuthDir, AuthApp, Web }: PaymentsAppData) =>
  formatted(
    edit(
      join(AuthDir, `lib/${AuthApp}/application.ex`),
      "MishkaPay.Registry",
      new RegExp(`(\\n\\s*)(${Web}\\.Endpoint\\n)`),
      (m) => m.replace(`${Web}.Endpoint`, `# Payments (immutable -add_payments)\n        MishkaPay.Registry,\n        ${Web}.Payments.Keys,\n        ${Web}.Payments.WebhookListener,\n        ${Web}.Endpoint`),
      "add_payments_application"
    )
  );

// Webhooks need the raw body, so the plug goes before Plug.Parsers
const add_payments_endpoint = ({ AuthDir, AuthApp }: PaymentsAppData) =>
  formatted(
    edit(
      join(AuthDir, `lib/${AuthApp}/endpoint.ex`),
      "MishkaPay.Webhook",
      /(\n\s*)(plug\(?Plug\.Parsers)/,
      (m) => m.replace(/plug\(?Plug\.Parsers/, (p) => `# Payment providers' signed webhooks: /pay/webhooks/<provider>/<master account id>\n  plug(MishkaPay.Webhook, at: "/pay/webhooks")\n\n  ${p}`),
      "add_payments_endpoint"
    )
  );

const ROUTES = (Web: string) => `
  # Plans and payments (immutable -add_payments)
  scope "/api/payments", ${Web} do
    pipe_through(:api_authenticated)

    get("/providers", PaymentsJSONController, :providers)
    get("/plans", PaymentsJSONController, :plans)
    post("/plans", PaymentsJSONController, :create_plan)
    post("/checkout", PaymentsJSONController, :checkout)
    get("/", PaymentsJSONController, :index)
    get("/:id", PaymentsJSONController, :show)
  end
`;

const add_payments_router = ({ AuthDir, AuthApp, Web }: PaymentsAppData) =>
  formatted(
    edit(
      join(AuthDir, `lib/${AuthApp}/router.ex`),
      "PaymentsJSONController",
      /(\n\s*pipeline :invitations do)/,
      (m) => `${ROUTES(Web)}${m}`,
      "add_payments_router"
    )
  );

const ROOT_CONFIG = `
# Payments (immutable -add_payments): mishka_pay's providers, and a folder per environment for
# mishka_installer's plugin registry
config :mishka_pay, providers: [MishkaPay.Providers.Stripe, MishkaPay.Providers.PayPal]

# mishka_pay's money library: exchange rates are not used
config :ex_money, auto_start_exchange_rate_service: false

config :mishka_installer, MishkaInstaller.MnesiaRepo,
  mnesia_dir: Path.expand("../.mnesia/#{config_env()}", __DIR__),
  essential: [MishkaInstaller.Event.Event, MishkaInstaller.Installer.Installer]
`;

const add_payments_config = ({ UmbrellaDir }: PaymentsAppData) =>
  formatted(
    edit(
      join(UmbrellaDir, "config", "config.exs"),
      "config :mishka_pay",
      /(\n# Import environment specific config)|(\nimport_config "#\{config_env\(\)\}\/config.exs")/,
      (m) => `${ROOT_CONFIG}${m}`,
      "add_payments_config"
    )
  );

// Tests charge nothing: the Fake gateway, and mishka_pay's HTTP client stubbed if anything reaches it
const add_payments_test_config = ({ UmbrellaDir, AuthApp, Web }: PaymentsAppData) =>
  formatted(
    edit(
      envConfigFile(UmbrellaDir, "test"),
      ":payments_gateway",
      /(import Config\n)/,
      (m) =>
        `${m}\n# Payments run on the Fake gateway in tests: no keys, no network\nconfig :${AuthApp}, :payments_gateway, ${Web}.Payments.Gateway.Fake\nconfig :mishka_pay, req_options: [plug: {Req.Test, MishkaPay.Client}]\n`,
      "add_payments_test_config"
    )
  );

const PAYMENT_GROUPS: KeyGroup[] = [
  {
    group: "stripe",
    comment: [
      "Stripe: https://dashboard.stripe.com/apikeys (sk_test_ keys in every environment but prod)",
      "Webhook endpoint: <auth host>/pay/webhooks/stripe/<master account id>; its signing secret is webhook_secret",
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
      "Webhook: <auth host>/pay/webhooks/paypal/<master account id>; webhook_id is its WH- id; live: \"true\" for live mode",
    ],
    keys: [
      ["client_id", ""],
      ["secret", ""],
      ["webhook_id", ""],
      ["live", ""],
    ],
  },
];

// Never overwrite a keys file: it may already hold pasted secrets
const add_payments_env_keys = ({ UmbrellaDir, AppNameSnake }: PaymentsAppData, env: ConfigEnv) =>
  existsSync(envKeyFile(UmbrellaDir, env, "payments"))
    ? [envKeyFile(UmbrellaDir, env, "payments")]
    : generateFile(
        { dir: envKeysDir(UmbrellaDir, env), filename: "payments.exs", content: keysFile(AppNameSnake, env, "payments", "Payments", PAYMENT_GROUPS) },
        "add_payments_keys"
      );

const RUNTIME_MARKER = "# Payments (external_service_keys/payments.exs)";

const add_payments_runtime_keys = ({ UmbrellaDir, AuthApp }: PaymentsAppData) =>
  formatted(
    edit(
      join(UmbrellaDir, "config", "runtime.exs"),
      RUNTIME_MARKER,
      /(_ = \{key, keys\}\n)/,
      (m) => `${m}\n${RUNTIME_MARKER}: a provider takes payments once its secret resolves\nconfig :${AuthApp}, payments: keys.(:payments)\n`,
      "add_payments_runtime_keys"
    )
  );

const add_payments_keys = async (data: PaymentsAppData) =>
  [
    ...(await Promise.all(CONFIG_ENVS.map((env) => add_payments_env_keys(data, env)))).flat(),
    ...(await add_payments_runtime_keys(data)),
  ];

// The sample plans load with the auth database's seeds
const add_payments_seeds = ({ SeedsFile, Web, Repo }: PaymentsAppData) =>
  existsSync(SeedsFile)
    ? edit(
        SeedsFile,
        "Payments.Seeds",
        /\s*$/,
        () => `\n\n# Sample plans, one subscription and one purchase (immutable -add_payments)\nif Code.ensure_loaded?(${Web}.Payments.Seeds), do: ${Web}.Payments.Seeds.run(${Repo})\n`,
        "add_payments_seeds"
      )
    : [];

// mishka_installer keeps its plugin registry in .mnesia/<env>
const add_payments_gitignore = ({ UmbrellaDir }: PaymentsAppData) => {
  const file = join(UmbrellaDir, ".gitignore");
  if (!existsSync(file)) return [];
  const content = readFileSync(file, "utf8");
  if (content.includes(".mnesia")) return [];
  writeFileSync(file, `${content.trimEnd()}\n\n# mishka_installer's plugin registry (immutable -add_payments)\n/.mnesia/\n`, "utf8");
  return [file];
};

export {
  add_payments_mix_dependency,
  add_payments_application,
  add_payments_endpoint,
  add_payments_router,
  add_payments_config,
  add_payments_test_config,
  add_payments_keys,
  add_payments_seeds,
  add_payments_gitignore,
};
