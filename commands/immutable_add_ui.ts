/**
 * Adds a React UI app <app>_<ui_name>_ui to the umbrella project (names always end in _ui),
 * registers it as a release component, syncs docker and installs its pnpm deps. Projects that
 * already ran add_auth get the sign in menu too. admin writes no UI: the admin UI is the Admin tab
 * of the auth app's LiveDashboard (/dev/dashboard/admin). Run from the umbrella root.
 *
 * Usage: immutable -add_ui <ui_name> [-quick]
 *
 * @module commands/immutable_add_ui
 * @example
 * ```sh
 * immutable -add_ui billing
 * ```
 */
import { exitOnError } from "@/utils/exit";
import { setLogLevel } from "@/utils/logger";
import { applyPinnedVersions } from "@/utils/versions";
import { parseFlags, positionalArgs } from "@/utils/flags";
import { requireArg } from "@/utils/command";
import { requireUiProject, run_add_ui, toUiName } from "@/composite/add_ui/command";

setLogLevel(5);
applyPinnedVersions(__dirname);

const USAGE = [
  "Usage: immutable -add_ui <ui_name> [-quick]\n\nExample: immutable -add_ui billing (creates <app>_billing_ui)\n\nadmin writes no UI: the admin UI is the Admin tab at /dev/dashboard/admin (add_auth)",
];

// Args: flags can go anywhere on the command line
const argv = process.argv.slice(2),
  { quick } = parseFlags(argv),
  [nameArg] = positionalArgs(argv);

const main = async () => {
  const uiName = toUiName(requireArg(nameArg, USAGE)),
    AppData = await requireUiProject();
  return run_add_ui(AppData, uiName, { quick });
};

main().catch(exitOnError);
