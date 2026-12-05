import { exitOnError } from "@/utils/exit";
import { add_payments } from "@/composite/add_payments";
import { getAppData, AppData } from "@/readers/get_app_data";
import { setUmbrellaDirCache, writeLog } from "@/utils/history_cache";
import { log, setLogLevel } from "@/utils/logger";
import { applyPinnedVersions } from "@/utils/versions";
import { parseFlags, positionalArgs } from "@/utils/flags";
import { run_command, start_quick_mode } from "@/utils/quick";

setLogLevel(3);
applyPinnedVersions(__dirname);

const USAGE = "Usage: immutable -add_payments [-quick]";

// immutable -add_payments: plans and checkout (mishka_pay) on the auth app's accounts; runs add_auth first if needed
const add_payments_to_app = async (appData: AppData, { quick }: { quick?: boolean } = {}) => {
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

const find_app_and_add_payments = async ({ quick }: { quick?: boolean } = {}) => {
  const appData = (await getAppData()) as AppData | null;
  if (!appData)
    return (
      console.error(
        "Could not find umbrella project. Please run this command from the umbrella root directory.",
      ),
      process.exit(1)
    );
  return add_payments_to_app(appData, { quick });
};

const main = async () => {
  const argv = process.argv.slice(2),
    { quick } = parseFlags(argv);
  if (positionalArgs(argv).length)
    return (console.error(`${USAGE}\nExample: immutable -add_payments`), process.exit(1));
  return find_app_and_add_payments({ quick });
};

main().catch(exitOnError);
