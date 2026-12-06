/**
 * Git helpers: initializes a project repository with a remote on the git domain, deletes an app's repositories and adds the apps as submodules. Installs and configures git first when missing.
 *
 * @module utils/git
 * @example
 * ```ts
 * import { initGitRepository } from "@/utils/git";
 * await initGitRepository(projectDir, "github.com/my_org");
 * ```
 */
import { execute } from "../runners";
import { log } from "./logger";
import { join } from "./path";
import { installPackage, tempDir, username } from "./os_adapter";
import { readdir } from "fs/promises";

const gitPrereq = {
  command: "git --version && git config --global user.name && git config --global user.email",
  recover: [
    installPackage("git"),
    `git config --global user.name '${username()}'`,
    `git config --global user.email '${username()}@localhost'`,
  ],
};

export const initGitRepository = async (projectDir: string, gitDomain: string) => {
  log({ level: 1, color: "BLUE" }, "\nInitializing git repository...");

  const projectName = projectDir.split("/").pop(),
    remoteUrl = `${gitDomain.replace(/\.git$/, "")}/${projectName}.git`;

  await execute(
    {
      command: [
        `git ls-remote ${remoteUrl} || true`,
        `gh repo create ${projectName} --private --confirm || true`,
        "git init",
        "git add .",
        'git commit -m "Initial commit"',
        `git remote add origin ${remoteUrl}`,
        "git push -u origin master",
      ],
      dir: projectDir,
      prereq: gitPrereq,
    },
    "git",
  );
};

export const deleteAppRepositories = async (appName: string, gitDomain?: string) => {
  if (!gitDomain) {
    throw new Error("Git domain is required to delete remote repositories");
  }

  log({ level: 1, color: "BLUE" }, `\nDeleting repositories for app: ${appName}`);

  const repositories = [`${appName}_umbrella`, `${appName}_lib`, `${appName}_ui`, `${appName}_web`],
    deleteCommands = repositories.map((repoName) => `gh repo delete ${repoName} --yes || true`);

  await execute(
    {
      command: deleteCommands,
      dir: tempDir(),
    },
    "deleteAppRepositories",
  );
};

export const addGitSubmodules = async (projectDir: string, appsDir: string, gitDomain: string) => {
  log({ level: 1, color: "BLUE" }, "\nSetting up git submodules...");

  try {
    const directories = (await readdir(appsDir, { withFileTypes: true }))
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name),
      projectName = projectDir.split("/").pop()?.replace("_umbrella", "") || "",
      repoCreationCommands = directories.map((dir) => {
        const repoName = dir === projectName ? `${projectName}_lib` : dir;
        return `gh repo create ${repoName} --private --confirm || true`;
      }),
      appInitCommands = directories.flatMap((dir) => {
        const repoName = dir === projectName ? `${projectName}_lib` : dir,
          submoduleUrl = `${gitDomain.replace(/\.git$/, "")}/${repoName}.git`,
          appPath = join(appsDir, dir);

        return [
          `cd ${appPath} && rm -rf .git`,
          `cd ${appPath} && git init`,
          `cd ${appPath} && git remote add origin ${submoduleUrl}`,
          `cd ${appPath} && git add .`,
          `cd ${appPath} && git commit -m "Initial commit"`,
          `cd ${appPath} && git push -u origin master`,
        ];
      }),
      submoduleCommands = [
        ...directories.map((dir) => `git rm -r --cached apps/${dir} || true`),
        ...directories.map((dir) => {
          const repoName = dir === projectName ? `${projectName}_lib` : dir,
            submoduleUrl = `${gitDomain.replace(/\.git$/, "")}/${repoName}.git`;
          return `git submodule add ${submoduleUrl} apps/${dir}`;
        }),
        'git commit -m "Add app submodules"',
        "git push -u origin master",
      ];

    await execute(
      {
        command: repoCreationCommands,
        dir: tempDir(),
      },
      "git",
    );

    await execute(
      {
        command: appInitCommands,
        dir: tempDir(),
        prereq: gitPrereq,
      },
      "git",
    );

    await execute(
      {
        command: submoduleCommands,
        dir: projectDir,
      },
      "git",
    );
  } catch (error) {
    log({ level: 1, color: "RED" }, "Error setting up submodules:", error);
    throw error;
  }
};
