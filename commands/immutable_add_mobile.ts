/**
 * Adds an Expo mobile app to the umbrella project: <app>_mobile, or <app>_<name>_mobile when a
 * name is given. Projects that already ran add_auth get the sign in panel too. Released alone
 * for android or ios with immutable -release. Run from the umbrella root.
 *
 * Usage: immutable -add_mobile [name] [-quick]
 *
 * @module commands/immutable_add_mobile
 * @example
 * ```sh
 * immutable -add_mobile
 * immutable -add_mobile driver
 * ```
 */
import { exitOnError } from "@/utils/exit";
import { setLogLevel } from "@/utils/logger";
import { applyPinnedVersions } from "@/utils/versions";
import { parseFlags, positionalArgs } from "@/utils/flags";
import { requireUmbrella } from "@/utils/command";
import { run_add_mobile } from "@/composite/add_mobile/command";

setLogLevel(3);
applyPinnedVersions(__dirname);

const USAGE = [
  "Usage: immutable -add_mobile [name] [-quick]",
  "Example: immutable -add_mobile             # <app>_mobile (component mobile)",
  "Example: immutable -add_mobile driver      # <app>_driver_mobile (component driver_mobile)",
];

// Args: flags can go anywhere on the command line
const argv = process.argv.slice(2),
  { quick } = parseFlags(argv),
  [nameArg] = positionalArgs(argv);

const main = async () => {
  if (nameArg === "-h" || nameArg === "--help") return USAGE.forEach((line) => console.log(line));
  const appData = await requireUmbrella();
  return run_add_mobile(appData, nameArg, { quick });
};

main().catch(exitOnError);
