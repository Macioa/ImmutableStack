/**
 * Adds the auth API app <app>_auth to the umbrella project and wires sign in into the named
 * UIs and mobile apps, or into every one when none are named. A number sets the auth API port
 * (1024-65535). Run from the umbrella root.
 *
 * Usage: immutable -add_auth [ui ...] [port] [-quick]
 *
 * @module commands/immutable_add_auth
 * @example
 * ```sh
 * immutable -add_auth
 * immutable -add_auth admin
 * immutable -add_auth admin web 5001
 * ```
 */
import { exitOnError } from "@/utils/exit";
import { setLogLevel } from "@/utils/logger";
import { applyPinnedVersions } from "@/utils/versions";
import { parseFlags, positionalArgs } from "@/utils/flags";
import { requireUmbrella } from "@/utils/command";
import { parse_auth_args, run_add_auth } from "@/composite/add_auth/command";

setLogLevel(3);
applyPinnedVersions(__dirname);

const USAGE = [
  "Usage: immutable -add_auth [ui ...] [port] [-quick]",
  "Example: immutable -add_auth                # every UI",
  "Example: immutable -add_auth admin          # only <app>_admin_ui",
  "Example: immutable -add_auth mobile         # only the mobile app <app>_mobile",
  "Example: immutable -add_auth admin web 5001",
];

// Args: flags can go anywhere on the command line
const argv = process.argv.slice(2),
  { quick } = parseFlags(argv),
  args = positionalArgs(argv);

const main = async () => {
  const { uiNames, port } = parse_auth_args(args, USAGE),
    appData = await requireUmbrella();
  return run_add_auth(appData, uiNames, { port, quick });
};

main().catch(exitOnError);
