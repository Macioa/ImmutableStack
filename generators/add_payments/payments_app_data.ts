/**
 * Builds PaymentsAppData, the names and dirs the payments generators use, from AppData.
 *
 * @module generators/add_payments/payments_app_data
 * @example
 * ```ts
 * import { paymentsAppData } from "@/generators/add_payments/payments_app_data";
 * const data = paymentsAppData(appData);
 * ```
 */
import { join } from "@/utils/path";
import type { AppData } from "@/readers/get_app_data";
import type { ApiAppData } from "@/generators/add_api";

/**
 * Payments live in their own API app (<app>_billing, BillingWeb) and database (<app>_billing_db,
 * <App>.BillingRepo). Auth accounts are the tenants: billing reads them, never writes them
 */
type PaymentsNames = {
  /** my_app_billing */
  BillingApp: string;
  /** BillingWeb */
  Web: string;
  /** MyApp.BillingRepo */
  Repo: string;
  /** AuthWeb: the auth app's namespace, for accounts and users */
  AuthWeb: string;
  /** MyApp.AuthRepo */
  AuthRepo: string;
  /** <umbrella>/apps/my_app_billing */
  BillingDir: string;
  /** <umbrella>/apps/my_app_billing_db */
  DbDir: string;
  /** <umbrella>/apps/my_app_billing/lib/my_app_billing/payments */
  PaymentsDir: string;
  /** <umbrella>/apps/my_app_billing/lib/my_app_billing/controllers */
  ControllersDir: string;
  /** <umbrella>/apps/my_app_billing/test/payments */
  TestDir: string;
  /** <umbrella>/apps/my_app_billing_db/priv/billing_repo/migrations */
  MigrationsDir: string;
  /** <umbrella>/apps/my_app_billing_db/priv/billing_repo/seeds.exs */
  SeedsFile: string;
};

type PaymentsAppData = ApiAppData & PaymentsNames;

const AUTH_API = { ApiNameSnake: "auth", ApiNameCamel: "AuthWeb" };
const BILLING_API = { ApiNameSnake: "billing", ApiNameCamel: "BillingWeb" };

const paymentsAppData = (appData: AppData): PaymentsAppData => {
  const { AppNameSnake, AppNameCamel, AppDir, AuthRepo } = appData,
    BillingApp = `${AppNameSnake}_billing`,
    BillingDir = join(AppDir, BillingApp),
    DbDir = join(AppDir, `${AppNameSnake}_billing_db`);
  return {
    ...(appData as ApiAppData),
    ...BILLING_API,
    BillingApp,
    Web: BILLING_API.ApiNameCamel,
    Repo: `${AppNameCamel}.BillingRepo`,
    AuthWeb: AUTH_API.ApiNameCamel,
    AuthRepo,
    BillingDir,
    DbDir,
    PaymentsDir: join(BillingDir, `lib/${BillingApp}/payments`),
    ControllersDir: join(BillingDir, `lib/${BillingApp}/controllers`),
    TestDir: join(BillingDir, "test/payments"),
    MigrationsDir: join(DbDir, "priv/billing_repo/migrations"),
    SeedsFile: join(DbDir, "priv/billing_repo/seeds.exs"),
  };
};

export { paymentsAppData, AUTH_API, BILLING_API };
export type { PaymentsAppData };
