/**
 * Adds a Phoenix web API app <app>_<api_name> to the umbrella project, on the given port
 * (1024-65535) or one resolved from the dev config. Run from the umbrella root.
 *
 * Usage: immutable -add_api <api_name> [port] [-quick]
 *
 * @module commands/immutable_add_api
 * @example
 * ```sh
 * immutable -add_api web2
 * immutable -add_api admin 5000
 * ```
 */
import { exitOnError } from "@/utils/exit";
import { setLogLevel } from "@/utils/logger";
import { applyPinnedVersions } from "@/utils/versions";
import { parseFlags, positionalArgs } from "@/utils/flags";
import { requireArg, requireUmbrella } from "@/utils/command";
import { parse_api_args, run_add_api } from "@/composite/add_api/command";

setLogLevel(3);
applyPinnedVersions(__dirname);

const USAGE = [
  "Usage: immutable -add_api <api_name> [port] [-quick]",
  "Example: immutable -add_api web2",
  "Example: immutable -add_api admin 5000",
];

// Args: flags can go anywhere on the command line
const argv = process.argv.slice(2),
  { quick } = parseFlags(argv),
  [nameArg, portArg] = positionalArgs(argv);

const main = async () => {
  const { apiName, port } = parse_api_args(requireArg(nameArg, USAGE), portArg),
    appData = await requireUmbrella();
  return run_add_api(appData, apiName, { port, quick });
};

main().catch(exitOnError);
