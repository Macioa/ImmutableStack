/**
 * Adds plans and checkout (mishka_pay: Stripe, PayPal) to the auth app's accounts:
 * subscription_plans, purchase_plans and payments in <app>_auth. Runs add_auth first if needed.
 * Takes no name. Run from the umbrella root.
 *
 * Usage: immutable -add_payments [-quick]
 *
 * @module commands/immutable_add_payments
 * @example
 * ```sh
 * immutable -add_payments
 * ```
 */
import { exitOnError } from "@/utils/exit";
import { setLogLevel } from "@/utils/logger";
import { applyPinnedVersions } from "@/utils/versions";
import { parseFlags, positionalArgs } from "@/utils/flags";
import { exitWithUsage, requireUmbrella } from "@/utils/command";
import { run_add_payments } from "@/composite/add_payments/command";

setLogLevel(3);
applyPinnedVersions(__dirname);

const USAGE = ["Usage: immutable -add_payments [-quick]", "Example: immutable -add_payments"];

// Args: flags can go anywhere on the command line
const argv = process.argv.slice(2),
  { quick } = parseFlags(argv),
  args = positionalArgs(argv);

const main = async () => {
  if (args.length) return exitWithUsage(USAGE);
  const appData = await requireUmbrella();
  return run_add_payments(appData, { quick });
};

main().catch(exitOnError);
