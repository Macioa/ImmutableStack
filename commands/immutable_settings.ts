/**
 * Saves key: value pairs to the local Immutable settings, or clears, prints or reads them.
 * Run from any directory.
 *
 * Usage: immutable -settings my_key: my_value [...]
 * Usage: immutable -settings -clear | -print | -get <key> [...]
 *
 * @module commands/immutable_settings
 * @example
 * ```sh
 * immutable -settings gitDom: github.com/my_org
 * immutable -settings -get gitDom
 * ```
 */
import { exitOnError } from "@/utils/exit";
import { setLogLevel } from "@/utils/logger";
import { run_settings } from "@/composite/settings/command";

setLogLevel(5);

// Args: everything after the -settings command
const [, , , ...args] = process.argv;

const main = async () => run_settings(args);

main().catch(exitOnError);
