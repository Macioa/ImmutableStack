import { exitOnError } from "@/utils/exit";
/*
** Immutable Init **
    Initialize a new project with Immutable Stack
      - requires a project name as an argument
*/
import { write_assets } from "@/assets";
import { install_all_deps } from "@/composite/init_deps";
import { init_agents } from "@/composite/init_agents";
import { init_docker } from "@/composite/init_docker";
import { init_graphify } from "@/composite/init_graphify";
import {
  init_phoenix_umbrella_app,
  scaffold_phoenix_umbrella,
} from "@/composite/init_phoenix/init_phoenix_umbrella_app";
import { build_tool_agnostic_init_tasks } from "@/composite/init_react/build_tool_agnostic_init_tasks";
import {
  init_react_app_with_vite,
  scaffold_react_app_with_vite,
} from "@/composite/init_react/init_react_app_with_vite";
import { gen_all_configs } from "@/generators/init_configs";
import { init_release } from "@/composite/release";
import { add_db } from "@/composite/add_db";
import {
  appDataFromAppnNameSnake,
  setAppData,
  type AppData as AppDataType,
} from "@/readers/get_app_data";
import { execute as exec } from "@/runners";
import { setUmbrellaDirCache, writeLog } from "@/utils/history_cache";
import { log, setLogFile, setLogLevel } from "@/utils/logger";
import { formatSeconds, timed } from "@/utils/profile";
import { flushFormat, setDeferredFormat } from "@/utils/format";
import { promptGitDomain } from "@/prompts/git";
import { initGitRepository, addGitSubmodules } from "@/utils/git";
import { join } from "@/utils/path";
import { applyPinnedVersions, readVersions } from "@/utils/versions";
import { parseFlags, positionalArgs } from "@/utils/flags";
import { DEFAULT_CACHE_DIR, link_dep_cache } from "@/utils/dep_cache";

setLogLevel(5);

const args = process.argv.slice(2);
const { db, cache, quick, agents } = parseFlags(args);
const [projectArg] = positionalArgs(args);

// Lowercase snake_case project name from the command line argument
const toProjectName = (arg: string) =>
  arg
    .toLowerCase()
    .replace(/[\s-]/g, "_")
    .replace(/[^a-z0-9_]/g, "");

// Sets the project's AppData, log file and deferred format, then asks for the git domain
const startInit = async (AppData: AppDataType) => {
  const { AppNameSnake } = AppData,
    _set = setAppData(AppData),
    // -cache and -quick stream logs to a file, skipping the terminal reading delay
    logFile =
      cache || quick
        ? setLogFile(join(DEFAULT_CACHE_DIR, "logs", `${AppNameSnake}_init.log`))
        : null;
  if (logFile) process.stdout.write(`Logging to ${logFile}\n`);

  // Files are formatted in one pass at the end; injectors needing formatted input use formatFirst
  setDeferredFormat(true);

  // Prompt for git domain
  return promptGitDomain();
};

// Scaffolds Phoenix and React, writes configs and the main database, then formats in one pass
const generateProject = async (AppData: AppDataType) => {
  const { AppNameSnake, UmbrellaDir } = AppData,
    _start = log(
      { level: 1, color: "GREEN" },
      `\n\n Generating ${AppNameSnake} App with Immutable Stack\n\n`,
    ),
    _cache = setUmbrellaDirCache(UmbrellaDir),
    _dir = await exec({ command: `mkdir -p .`, dir: UmbrellaDir }, "init_proj"),
    // Phoenix and Vite scaffold into separate folders, so they run together
    _scaffold = await timed("scaffold (phx.new + vite)", () =>
      Promise.all([
        init_docker(AppData),
        scaffold_phoenix_umbrella(AppData),
        scaffold_react_app_with_vite(AppData, "ui", { offline: cache }),
      ]),
    ),
    _init = await timed("configure phoenix + assets", () =>
      Promise.all([
        init_phoenix_umbrella_app(AppData, "ui", "web", { scaffold: false }),
        write_assets(AppData, "ui"),
      ]),
    ),
    _react = await timed("configure react", () =>
      init_react_app_with_vite(AppData, "ui", { scaffold: false }),
    ),
    _build_tools = await timed("ui build tools", () =>
      build_tool_agnostic_init_tasks(AppData, "ui"),
    ),
    _configs = await timed("configs + release", async () => [
      await gen_all_configs(AppData),
      await init_release(AppData),
    ]),
    // phx.new ran without Ecto: the main database (AppName.Repo) is its own app and component,
    // added like any other once the components list exists
    _db = await timed("main database (add_db)", () => add_db(AppData, AppNameSnake));

  return timed("format (one pass)", async () => {
    setDeferredFormat(false);
    return flushFormat();
  });
};

// Links the dep cache, installs deps, cleans up and sets up agents and graphify
const installProject = async (
  AppData: AppDataType,
  { projectName, version }: { projectName: string; version: string },
) => {
  const { AppNameSnake, UmbrellaDir } = AppData,
    _linked = cache && link_dep_cache(AppData),
    _written = writeLog(UmbrellaDir, `init_project_${projectName}`),
    // Compiling is left to the first mix phx.server
    _deps = await timed("deps (mix + pnpm)", () => install_all_deps(AppData, { offline: cache })),
    _cleanup = await exec(
      {
        command: `rm -rf ${AppNameSnake} ${AppNameSnake}_umbrella`,
        dir: UmbrellaDir,
      },
      "init_proj",
    ),
    // Links agent rules before graphify writes its sections through those links
    _agents = await timed("agents (agentsync)", () => init_agents(AppData, { agents, version }));

  return timed("graphify (background)", () => init_graphify(AppData, { background: true, agents }));
};

// Reports the total time, then initializes git only if a git domain is provided
const finishInit = async (
  { UmbrellaDir }: AppDataType,
  {
    projectName,
    initStart,
    gitDomain,
  }: {
    projectName: string;
    initStart: number;
    gitDomain: Awaited<ReturnType<typeof promptGitDomain>>;
  },
) => {
  log(
    { level: 1, color: "GREEN" },
    `\n\nInitialization Complete.\n\nGenerated ${projectName}_umbrella`,
  );
  process.stdout.write(`  [time] ${"total".padEnd(28)} ${formatSeconds(Date.now() - initStart)}\n`);

  // Initialize git repository and submodules only if git domain is provided
  if (gitDomain) {
    await initGitRepository(UmbrellaDir, gitDomain);
    await addGitSubmodules(UmbrellaDir, join(UmbrellaDir, "apps"), gitDomain);

    log({ level: 1, color: "GREEN" }, `\n\nGit repository initialized with submodules.\n\n`);
  }
};

async function main() {
  if (!projectArg) {
    console.error(
      "Usage: node init_proj.js <project_name> [-sqlite] [-cache] [-quick] [-agents claude,cursor,...]\n   Or: immutable -init <project_name> [-sqlite] [-cache] [-quick] [-agents claude,cursor,...]",
    );
    process.exit(1);
  }
  applyPinnedVersions(__dirname);
  const { AGENTSYNC_VERSION } = readVersions(__dirname),
    projectName = toProjectName(projectArg),
    AppData = await appDataFromAppnNameSnake(projectName, false, db),
    initStart = Date.now(),
    gitDomain = await startInit(AppData),
    _generated = await generateProject(AppData),
    _installed = await installProject(AppData, { projectName, version: AGENTSYNC_VERSION });

  return finishInit(AppData, { projectName, initStart, gitDomain });
}

main().catch(exitOnError);
