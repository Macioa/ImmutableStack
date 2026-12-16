/**
 * The add_payments command's operations: quick mode, generation and its log.
 *
 * @module composite/add_payments/command
 * @example
 * ```ts
 * import { run_add_payments } from "@/composite/add_payments/command";
 * await run_add_payments(appData, { quick: true });
 * ```
 */
import { add_payments } from "@/composite/add_payments";
import { AppData } from "@/readers/get_app_data";
import { setUmbrellaDirCache, writeLog } from "@/utils/history_cache";
import { log } from "@/utils/logger";
import { run_command, start_quick_mode } from "@/utils/quick";

/** Adds plans and checkout (mishka_pay) on the auth app's accounts; runs add_auth first if needed */
const run_add_payments = async (appData: AppData, { quick }: { quick?: boolean } = {}) => {
  const { AppNameSnake, UmbrellaDir } = appData,
    _quick = start_quick_mode(AppNameSnake, "add_payments", { quick }),
    _cache = setUmbrellaDirCache(UmbrellaDir),
    _logged = log({ level: 1, color: "GREEN" }, `\n\n Adding payments to ${AppNameSnake}\n\n`);

  await run_command(async () => {
    await add_payments(appData);
    writeLog(UmbrellaDir, "add_payments");
  });

  log(
    { level: 1, color: "GREEN" },
    `\n\nPayments added: subscription_plans, purchase_plans and payments in ${AppNameSnake}_auth.\nAdd keys in config/<env>/external_service_keys/payments.exs or Infisical.\n`,
  );
};

export { run_add_payments };
