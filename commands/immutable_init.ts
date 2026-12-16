/**
 * Initializes a new Immutable Stack project, <project_name>_umbrella, in the current directory:
 * Phoenix umbrella, React (Vite) UI, configs, release, the main database, deps, agent rules and
 * graphify. -sqlite uses SQLite instead of Postgres; -cache installs offline from the shared dep
 * cache. Git is initialized only when a git domain is given at the prompt.
 *
 * Usage: immutable -init <project_name> [-sqlite] [-cache] [-quick] [-agents claude,cursor,...]
 *
 * @module commands/immutable_init
 * @example
 * ```sh
 * immutable -init sample_proj -sqlite -cache
 * immutable -init sample_proj -agents claude,cursor
 * ```
 */
import { exitOnError } from "@/utils/exit";
import { appDataFromAppnNameSnake } from "@/readers/get_app_data";
import { setLogLevel } from "@/utils/logger";
import { applyPinnedVersions, readVersions } from "@/utils/versions";
import { parseFlags, positionalArgs } from "@/utils/flags";
import { requireArg, toProjectName } from "@/utils/command";
import { run_init } from "@/composite/init/command";

setLogLevel(5);

const USAGE = [
  "Usage: node init_proj.js <project_name> [-sqlite] [-cache] [-quick] [-agents claude,cursor,...]\n   Or: immutable -init <project_name> [-sqlite] [-cache] [-quick] [-agents claude,cursor,...]",
];

// Args: flags can go anywhere on the command line
const argv = process.argv.slice(2),
  { db, cache, quick, agents } = parseFlags(argv),
  [projectArg] = positionalArgs(argv);

const main = async () => {
  const projectName = toProjectName(requireArg(projectArg, USAGE)),
    _pinned = applyPinnedVersions(__dirname),
    { AGENTSYNC_VERSION } = readVersions(__dirname),
    AppData = await appDataFromAppnNameSnake(projectName, false, db);
  return run_init(AppData, { projectName, version: AGENTSYNC_VERSION, cache, quick, agents });
};

main().catch(exitOnError);
