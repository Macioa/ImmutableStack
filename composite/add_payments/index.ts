/**
 * Adds plans and checkout (mishka_pay) to the auth app's accounts, running add_auth and the billing API first when missing.
 *
 * @module composite/add_payments/index
 * @example
 * ```ts
 * import { add_payments } from "@/composite/add_payments";
 * await add_payments(appData);
 * ```
 */
import { existsSync } from "fs";
import { AppData } from "@/readers/get_app_data";
import { ApiAppData } from "@/generators/add_api";
import { add_auth } from "@/composite/add_auth";
import { has_auth_app } from "@/utils/auth_app";
import { add_api } from "@/composite/add_api";
import { add_db } from "@/composite/add_db";
import { resolve_api_port } from "@/injectors/add_api/inject_api_to_dev_config";
import { inject_packages_to_dep_manager } from "@/injectors/release";
import { execute } from "@/runners";
import {
  AUTH_API,
  BILLING_API,
  paymentsAppData,
  gen_payments_schemas,
  gen_payments_gateway,
  gen_payments_context,
  gen_payments_subscriptions,
  gen_payments_limits,
  auth_logs_changes,
  gen_payments_plan_notices,
  gen_payments_open_checkout,
  gen_payments_billing_ui,
  gen_payments_bills,
  gen_payments_controller,
  gen_payments_migration,
  gen_payments_seeds,
  gen_payments_tests,
  gen_payments_subscription_tests,
  gen_payments_typescript,
} from "@/generators/add_payments";
import {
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
} from "@/injectors/add_payments";
import { add_payments_billing_panel } from "@/injectors/add_payments/billing_panel";
import { log } from "@/utils/logger";
import { timed } from "@/utils/profile";

const apiData = (appData: AppData, api: typeof AUTH_API): ApiAppData =>
  resolve_api_port({ ...(appData as ApiAppData), ...api });

/** Payments need accounts and signed-in users: run add_auth first when the project has none
 */
const ensure_auth = async (appData: AppData) => {
  if (has_auth_app(appData)) return [];
  log({ level: 1, color: "YELLOW" }, "\nNo auth app yet: running add_auth first...\n");
  return timed("add_auth", () => add_auth(apiData(appData, AUTH_API)));
};

const add_billing_api = (billing: ApiAppData) => {
  const _logged = log({ level: 2, color: "BLUE" }, "\nAdding the billing API...");
  return timed("billing api (add_api)", () => add_api(billing, { movePackages: false }));
};

const add_billing_db = (appData: AppData, BillingDir: string) => {
  const _logged = log({ level: 2, color: "BLUE" }, "\nAdding the billing database...");
  return timed("billing database (add_db)", () =>
    add_db(appData, "billing", { usedBy: [BillingDir], movePackages: false }),
  );
};

/**
 * The billing API (<app>_billing) and its database (<app>_billing_db, BillingRepo), each added
 * only when missing, so a billing API made earlier by -add_api still gets its database
 */
const ensure_billing = async (appData: AppData) => {
  const billing = apiData(appData, BILLING_API),
    { BillingDir, DbDir } = paymentsAppData(billing),
    api = existsSync(BillingDir) ? [] : await add_billing_api(billing),
    db = existsSync(DbDir) ? [] : await add_billing_db(appData, BillingDir);
  return [...api, ...db];
};

/**
 * immutable -add_payments: a billing API and database with plans, subscriptions, purchases and payments
 * per auth account, taken through mishka_pay (Stripe, PayPal). Accounts switch and cancel plans in
 * the account window's Billing panel, plans limit members, and per_member plans follow them. Running
 * it again adds only what is missing.
 */
const add_payments = async (appData: AppData) => {
  const auth = await ensure_auth(appData),
    billing = await ensure_billing(appData),
    data = paymentsAppData(apiData(appData, BILLING_API)),
    _adding = log({ level: 2, color: "BLUE" }, "\nAdding payments to the billing app..."),
    depsBeforeGeneratorsFormatMishkaPayCode = await timed("payments mix deps", () =>
      add_payments_mix_dependency(data),
    ),
    generators = await timed("payments generators", () =>
      Promise.all([
        gen_payments_schemas(data),
        gen_payments_gateway(data),
        gen_payments_context(data),
        gen_payments_subscriptions(data),
        gen_payments_limits(data),
        gen_payments_plan_notices(data),
        gen_payments_open_checkout(data),
        gen_payments_billing_ui(data),
        gen_payments_bills(data),
        gen_payments_controller(data),
        gen_payments_migration(data),
        gen_payments_seeds(data),
        ...(auth_logs_changes(data)
          ? [gen_payments_tests(data), gen_payments_subscription_tests(data)]
          : []),
        gen_payments_typescript(data),
      ]),
    ),
    _wiring = log(
      { level: 2, color: "BLUE" },
      "\nWiring payments into config, the endpoint and the router...",
    ),
    sharedConfigFilesInjectedSequentially = await timed("payments config", async () => [
      await add_payments_config(data),
      await add_payments_runtime_config(data),
      await add_payments_test_config(data),
      await add_payments_keys(data),
      await add_payments_application(data),
      await add_payments_endpoint(data),
      await add_payments_router(data),
      add_payments_seeds(data),
      await add_payments_billing_panel(data),
      add_payments_gitignore(data),
    ]),
    packages = await timed("payments packages", () => inject_packages_to_dep_manager(data)),
    _depManagerRecompiledSoMishkaPayAppsStartBeforeBilling = await timed(
      "dep manager recompile",
      () =>
        execute(
          { command: "mix deps.compile imm_dep_manager --force", dir: data.UmbrellaDir },
          "add_payments",
        ),
    );

  log({ level: 2, color: "GREEN" }, "\nPayments added.");

  return [
    ...auth,
    ...billing,
    ...depsBeforeGeneratorsFormatMishkaPayCode,
    ...generators.flat(),
    ...sharedConfigFilesInjectedSequentially.flat(),
    ...packages,
  ].flat();
};

export { add_payments };
