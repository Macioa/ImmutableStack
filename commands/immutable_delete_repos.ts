/**
 * Deletes all git repositories for the given app name on the git domain saved in settings
 * (gitDom). Set the domain first with immutable -settings. Run from any directory.
 *
 * Usage: immutable -delete_repos <app_name>
 *
 * @module commands/immutable_delete_repos
 * @example
 * ```sh
 * immutable -delete_repos <app_name>
 * ```
 */
import { exitOnError } from "@/utils/exit";
import { setLogLevel } from "@/utils/logger";
import { requireArg, toProjectName } from "@/utils/command";
import { requireGitDomain, run_delete_repos } from "@/composite/delete_repos/command";

setLogLevel(5);

const USAGE = [
  "Usage: node immutable_delete_repos.ts <app_name>\n   Or: immutable -delete_repos <app_name>",
];

// Args: the app name is the first arg
const argv = process.argv.slice(2),
  [appArg] = argv;

const main = async () => {
  const appName = toProjectName(requireArg(appArg, USAGE)),
    gitDomain = await requireGitDomain();
  return run_delete_repos(appName, gitDomain);
};

main().catch(exitOnError);
