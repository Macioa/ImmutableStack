/**
 * The delete_repos command's operations: find the git domain, then delete the app's repositories.
 *
 * @module composite/delete_repos/command
 * @example
 * ```ts
 * import { requireGitDomain, run_delete_repos } from "@/composite/delete_repos/command";
 * await run_delete_repos("my_app", await requireGitDomain());
 * ```
 */
import { log } from "@/utils/logger";
import { getSetting } from "@/utils/settings";
import { deleteAppRepositories } from "@/utils/git";

const GIT_DOMAIN_MISSING =
  "Git domain not found in settings. Please set it first with: immutable -settings gitDomain: <your_git_domain>";

/** The git domain from settings, otherwise an error and exit */
const requireGitDomain = async (): Promise<string> => {
  const gitDomain = await getSetting("gitDom");
  return gitDomain || (console.error(GIT_DOMAIN_MISSING), process.exit(1));
};

/** Deletes every repository of appName on the git domain, exiting 1 on failure */
const run_delete_repos = async (appName: string, gitDomain: string) => {
  try {
    await deleteAppRepositories(appName, gitDomain);
    log(
      { level: 1, color: "GREEN" },
      `\n\nSuccessfully deleted all repositories for ${appName}\n\n`,
    );
  } catch (error) {
    log({ level: 1, color: "RED" }, `Failed to delete repositories: ${error}`);
    process.exit(1);
  }
};

export { requireGitDomain, run_delete_repos };
