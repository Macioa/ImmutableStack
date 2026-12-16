/**
 * Prompts for the git domain used for remote repositories, defaulting to the saved gitDom setting and saving a new answer.
 *
 * @module prompts/git
 * @example
 * ```ts
 * import { promptGitDomain } from "@/prompts/git";
 * const gitDomain = await promptGitDomain();
 * ```
 */
import { getSetting, updateSetting } from "@/utils/settings";
import { promptUser } from "./index";

const promptNewGitDomain = async (defaultDomain: Awaited<ReturnType<typeof getSetting>>) => {
  const domain = await promptUser("Enter git domain for remote repository", defaultDomain);

  if (domain && domain !== defaultDomain) await updateSetting({ gitDom: domain });

  return domain || defaultDomain || "";
};

export const promptGitDomain = async (): Promise<string> => {
  const defaultDomain = await getSetting("gitDom");

  // @ts-ignore
  if (defaultDomain === "false") return false;
  else if (typeof defaultDomain === "string") return defaultDomain;

  return promptNewGitDomain(defaultDomain);
};
