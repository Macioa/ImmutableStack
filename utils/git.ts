/**
 * Git helpers: initializes a project repository with a private remote on the git domain, deletes an app's repositories and adds the apps as submodules. Installs and configures git first when missing. Paths use node's path module, so the same calls work on Windows, macOS and Linux.
 *
 * @module utils/git
 * @example
 * ```ts
 * import { initGitRepository } from "@/utils/git";
 * await initGitRepository(projectDir, "github.com/my_org");
 * ```
 */
import { basename } from "path";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "fs";
import { getSetting } from "./settings";
import { gitattributes } from "../generators/init_configs/gen_line_endings";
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

const BRANCH = "main";

/** "github.com/my_org", "https://github.com/my_org/" or "my_org.git" as https://github.com/my_org */
const domainUrl = (gitDomain: string) => {
  const trimmed = gitDomain.replace(/\.git$/, "").replace(/\/+$/, "");
  return /^https?:\/\//.test(trimmed) ? trimmed : `https://${trimmed}`;
};

/** The owner (user or org) gh creates repositories under: the domain's last segment */
const domainOwner = (gitDomain: string) => basename(domainUrl(gitDomain));

const remoteUrl = (gitDomain: string, repo: string) => `${domainUrl(gitDomain)}/${repo}.git`;

/** The repository of an app folder: the lib is <project>_lib, every other app keeps its folder name */
const appRepoName = (dir: string, projectName: string) =>
  dir === projectName ? `${projectName}_lib` : dir;

/** "private" unless the gitPrivate setting is "false" (immutable -settings gitPrivate: false) */
const repoVisibility = async () =>
  (await getSetting("gitPrivate")) === "false" ? "public" : "private";

/**
 * Repo on the owner (private by default), then a first commit on main pushed to it.
 * An existing repo is reused; a failed create (rate limit, auth) stops there with gh's message.
 */
const repoCommands = (gitDomain: string, repo: string, { visibility = "private" } = {}) => [
  `gh repo view ${domainOwner(gitDomain)}/${repo} --json name || gh repo create ${domainOwner(gitDomain)}/${repo} --${visibility}`,
  "git init",
  "git config core.autocrlf false",
  "git add -A",
  'git commit -m "Initial commit"',
  `git branch -M ${BRANCH}`,
  `git remote add origin ${remoteUrl(gitDomain, repo)}`,
  `git push -u origin ${BRANCH}`,
];

export const initGitRepository = async (projectDir: string, gitDomain: string) => {
  log({ level: 1, color: "BLUE" }, "\nInitializing git repository...");
  writeLineEndings(projectDir);

  await execute(
    {
      command: repoCommands(gitDomain, basename(projectDir), {
        visibility: await repoVisibility(),
      }),
      dir: projectDir,
      prereq: gitPrereq,
    },
    "git",
  );
};

/** owner/repo of every submodule url in the umbrella's .gitmodules */
const submoduleRepos = (umbrellaDir: string) => {
  const file = join(umbrellaDir, ".gitmodules");
  return existsSync(file)
    ? [...readFileSync(file, "utf8").matchAll(/url\s*=\s*(\S+)/g)].map(([, url]) =>
        url
          .replace(/\.git$/, "")
          .split(/[/:]/)
          .slice(-2)
          .join("/"),
      )
    : [];
};

/**
 * Deletes the umbrella's repo and every child repo: its .gitmodules entries plus every app folder.
 * Runs from the umbrella, or from its parent folder with the app name.
 */
export const deleteAppRepositories = async (
  appName: string,
  gitDomain?: string,
  { dir = process.cwd() } = {},
) => {
  if (!gitDomain) {
    throw new Error("Git domain is required to delete remote repositories");
  }

  log({ level: 1, color: "BLUE" }, `\nDeleting repositories for app: ${appName}`);

  const owner = domainOwner(gitDomain),
    umbrellaDir = existsSync(join(dir, "apps")) ? dir : join(dir, `${appName}_umbrella`),
    appsDir = join(umbrellaDir, "apps"),
    appDirs = existsSync(appsDir)
      ? readdirSync(appsDir, { withFileTypes: true })
          .filter((entry) => entry.isDirectory())
          .map((entry) => entry.name)
          .filter(isApp(appsDir))
      : [],
    repositories = [
      ...new Set([
        `${owner}/${appName}_umbrella`,
        ...submoduleRepos(umbrellaDir),
        ...appDirs.map((app) => `${owner}/${appRepoName(app, appName)}`),
      ]),
    ],
    deleteCommands = repositories.map((repo) => `gh repo delete ${repo} --yes || true`);

  await execute({ command: deleteCommands, dir: tempDir() }, "deleteAppRepositories");
};

/** Every repo this tool creates gets LF line endings on every OS; an existing .gitattributes is kept */
const writeLineEndings = (repoDir: string) => {
  const file = join(repoDir, ".gitattributes");
  if (!existsSync(file)) writeFileSync(file, gitattributes);
};

/** An app has a mix.exs or package.json; apps/node_modules and apps/lint are not apps */
const isApp = (appsDir: string) => (dir: string) =>
  ["mix.exs", "package.json"].some((file) => existsSync(join(appsDir, dir, file)));

const LINKS_START = "<!-- immgit:repos -->";
const LINKS_END = "<!-- /immgit:repos -->";

/** The app README's links to the umbrella and every other app, in the block immgit keeps updated */
const linksBlock = (app: string, apps: string[], { gitDomain = "", projectName = "" } = {}) => {
  const umbrella = `${projectName}_umbrella`,
    link = (repo: string) => `[${repo}](${domainUrl(gitDomain)}/${repo})`,
    siblings = apps
      .filter((other) => other !== app)
      .map((other) => `- ${link(appRepoName(other, projectName))} (\`apps/${other}\`)`);
  return [
    LINKS_START,
    "## Repositories",
    "",
    `Part of ${link(umbrella)}. Other apps:`,
    "",
    ...siblings,
    LINKS_END,
  ].join("\n");
};

/** The umbrella README's list of every app repo, in the same block immgit keeps updated */
const umbrellaLinksBlock = (apps: string[], { gitDomain = "", projectName = "" } = {}) =>
  [
    LINKS_START,
    "## Repositories",
    "",
    "Apps in this project:",
    "",
    ...apps.map((app) => {
      const repo = appRepoName(app, projectName);
      return `- [${repo}](${domainUrl(gitDomain)}/${repo}) (\`apps/${app}\`)`;
    }),
    LINKS_END,
  ].join("\n");

/** Writes or replaces the links block in a README.md; the rest of the README is kept */
const writeReadmeLinks = (appPath: string, block: string) => {
  const file = join(appPath, "README.md"),
    current = existsSync(file) ? readFileSync(file, "utf8") : `# ${basename(appPath)}\n`,
    from = current.indexOf(LINKS_START),
    to = current.indexOf(LINKS_END),
    next =
      from >= 0 && to > from
        ? current.slice(0, from) + block + current.slice(to + LINKS_END.length)
        : `${current.replace(/\s*$/, "")}\n\n${block}\n`;
  if (next !== current) writeFileSync(file, next);
};

/** Each app folder as its own repo (private by default), pushed */
const initAppRepository = async (
  appPath: string,
  repo: string,
  { gitDomain = "", visibility = "private", links = "" } = {},
) => {
  writeLineEndings(appPath);
  writeReadmeLinks(appPath, links);
  await execute(
    { command: repoCommands(gitDomain, repo, { visibility }), dir: appPath, prereq: gitPrereq },
    "git",
  );
};

/**
 * A repository per app, added to the umbrella as submodules. The apps push one at a time: parallel
 * pushes collide in the credential helper (exit 128 on Windows).
 */
export const addGitSubmodules = async (projectDir: string, appsDir: string, gitDomain: string) => {
  log({ level: 1, color: "BLUE" }, "\nSetting up git submodules...");

  try {
    const directories = (await readdir(appsDir, { withFileTypes: true }))
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .filter(isApp(appsDir)),
      projectName = basename(projectDir).replace(/_umbrella$/, ""),
      visibility = await repoVisibility(),
      submoduleCommands = [
        ...directories.map((dir) => `git rm -r -q --cached apps/${dir} || true`),
        ...directories.map(
          (dir) =>
            `git submodule add ${remoteUrl(gitDomain, appRepoName(dir, projectName))} apps/${dir}`,
        ),
        "git add README.md",
        'git commit -m "Add app submodules"',
        `git push -u origin ${BRANCH}`,
      ];

    await directories.reduce(
      (previous, dir) =>
        previous.then(() =>
          initAppRepository(join(appsDir, dir), appRepoName(dir, projectName), {
            gitDomain,
            visibility,
            links: linksBlock(dir, directories, { gitDomain, projectName }),
          }),
        ),
      Promise.resolve(),
    );

    writeReadmeLinks(projectDir, umbrellaLinksBlock(directories, { gitDomain, projectName }));
    await execute({ command: submoduleCommands, dir: projectDir }, "git");
  } catch (error) {
    log({ level: 1, color: "RED" }, "Error setting up submodules:", error);
    throw error;
  }
};
