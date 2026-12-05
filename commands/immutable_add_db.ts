/**
 * Adds a database to the umbrella project: a new <app>_<name>_db app holding <App>.<Name>Repo,
 * wired into the umbrella's config, deps and release. -time_series and -vector add those
 * aspects (TimescaleDB, pgvector) to the database. Run from the umbrella root.
 *
 * Usage: immutable -add_db <name> [-time_series] [-vector] [-quick]
 *
 * @module commands/immutable_add_db
 * @example
 * ```sh
 * immutable -add_db events -time_series
 * immutable -add_db search -vector
 * ```
 */
import { exitOnError } from "@/utils/exit";
import { setLogLevel } from "@/utils/logger";
import { applyPinnedVersions } from "@/utils/versions";
import { parseFlags, positionalArgs } from "@/utils/flags";
import { requireArg, requireUmbrella, toSnakeName } from "@/utils/command";
import { run_add_db } from "@/composite/add_db/command";

setLogLevel(3);
applyPinnedVersions(__dirname);

const USAGE = [
  "Usage: immutable -add_db <name> [-time_series] [-vector] [-quick]",
  "Example: immutable -add_db events -time_series      # <app>_events_db holding <App>.EventsRepo",
  "Example: immutable -add_db search -vector",
  "Example: immutable -add_db analytics -time_series -vector",
];

// Args: flags can go anywhere on the command line
const argv = process.argv.slice(2),
  { quick, aspects } = parseFlags(argv),
  [nameArg] = positionalArgs(argv);

const main = async () => {
  const name = toSnakeName(requireArg(nameArg, USAGE)),
    appData = await requireUmbrella();
  return run_add_db(appData, name, { quick, aspects });
};

main().catch(exitOnError);
