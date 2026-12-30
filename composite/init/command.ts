/**
 * The init command's operations: project name, logs, generation, installs and git.
 *
 * @module composite/init/command
 * @example
 * ```ts
 * import { run_init } from "@/composite/init/command";
 * await run_init(appData, { projectName: "sample_proj", ...options });
 * ```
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
import { strip_phx_new_comments } from "@/injectors/init_phoenix/strip_phx_new_comments";
import { gen_all_configs } from "@/generators/init_configs";
import { gen_asset_stream_migration } from "@/generators/init_phoenix/gen_asset_stream";
import { init_release } from "@/composite/release";
import { add_db } from "@/composite/add_db";
import { setAppData, type AppData as AppDataType } from "@/readers/get_app_data";
import { execute as exec } from "@/runners";
import { setUmbrellaDirCache, writeLog } from "@/utils/history_cache";
import { log, setLogFile } from "@/utils/logger";
import { formatSeconds, timed } from "@/utils/profile";
import { flushFormat, setDeferredFormat } from "@/utils/format";
import { promptGitDomain } from "@/prompts/git";
import { initGitRepository, addGitSubmodules } from "@/utils/git";
import { join } from "@/utils/path";
import { DEFAULT_CACHE_DIR, link_dep_cache } from "@/utils/dep_cache";

type RunInitOptions = {
  projectName: string;
  version: string;
  cache: boolean;
  quick: boolean;
  agents: string[];
};

const deferFormatToOnePassAtEndInjectorsUseFormatFirst = () => setDeferredFormat(true);

/** Sets the project's AppData, log file and deferred format, then asks for the git domain */
const startInit = async (AppData: AppDataType, { cache, quick }: RunInitOptions) => {
  const { AppNameSnake } = AppData,
    _set = setAppData(AppData),
    logFileSkippingTerminalDelay =
      cache || quick
        ? setLogFile(join(DEFAULT_CACHE_DIR, "logs", `${AppNameSnake}_init.log`))
        : null;
  if (logFileSkippingTerminalDelay)
    process.stdout.write(`Logging to ${logFileSkippingTerminalDelay}\n`);

  deferFormatToOnePassAtEndInjectorsUseFormatFirst();

  return promptGitDomain();
};

/** Scaffolds Phoenix and React, writes configs and the main database, then formats in one pass */
const generateProject = async (AppData: AppDataType, { cache }: RunInitOptions) => {
  const { AppNameSnake, UmbrellaDir } = AppData,
    _start = log(
      { level: 1, color: "GREEN" },
      `\n\n Generating ${AppNameSnake} App with Immutable Stack\n\n`,
    ),
    _cache = setUmbrellaDirCache(UmbrellaDir),
    _dir = await exec({ command: `mkdir -p .`, dir: UmbrellaDir }, "init_proj"),
    _scaffoldSeparateFoldersInParallel = await timed("scaffold (phx.new + vite)", () =>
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
    _mainRepoAsOwnComponentAfterComponentsList = await timed("main database (add_db)", () =>
      add_db(AppData, AppNameSnake),
    ),
    _inTheDatabaseAppAddDbJustMade = await gen_asset_stream_migration(AppData),
    _onceInjectorsNoLongerAnchorOnComments = await strip_phx_new_comments(AppData);

  return timed("format (one pass)", async () => {
    setDeferredFormat(false);
    return flushFormat();
  });
};

/** Links the dep cache, installs deps, cleans up and sets up agents and graphify */
const installProject = async (
  AppData: AppDataType,
  { projectName, version, cache, agents }: RunInitOptions,
) => {
  const { AppNameSnake, UmbrellaDir } = AppData,
    _linked = cache && link_dep_cache(AppData),
    _written = writeLog(UmbrellaDir, `init_project_${projectName}`),
    _depsUncompiledUntilFirstPhxServer = await timed("deps (mix + pnpm)", () =>
      install_all_deps(AppData, { offline: cache }),
    ),
    _cleanup = await exec(
      {
        command: `rm -rf ${AppNameSnake} ${AppNameSnake}_umbrella`,
        dir: UmbrellaDir,
      },
      "init_proj",
    ),
    _agentRuleLinksBeforeGraphifyWritesThroughThem = await timed("agents (agentsync)", () =>
      init_agents(AppData, { agents, version }),
    );

  return timed("graphify (background)", () => init_graphify(AppData, { background: true, agents }));
};

/** Reports the total time, then initializes git only if a git domain is provided */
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

  if (gitDomain) {
    await initGitRepository(UmbrellaDir, gitDomain);
    await addGitSubmodules(UmbrellaDir, join(UmbrellaDir, "apps"), gitDomain);

    log({ level: 1, color: "GREEN" }, `\n\nGit repository initialized with submodules.\n\n`);
  }
};

/** Generates and installs project <projectName>_umbrella, then initializes git when asked */
const run_init = async (AppData: AppDataType, options: RunInitOptions) => {
  const { projectName } = options,
    initStart = Date.now(),
    gitDomain = await startInit(AppData, options),
    _generated = await generateProject(AppData, options),
    _installed = await installProject(AppData, options);

  return finishInit(AppData, { projectName, initStart, gitDomain });
};

export { run_init };
