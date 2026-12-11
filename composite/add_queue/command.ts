/**
 * The add_queue command's operations: checks, quick mode, generation, deps and its log.
 *
 * @module composite/add_queue/command
 * @example
 * ```ts
 * import { run_add_queue } from "@/composite/add_queue/command";
 * await run_add_queue(appData, { name: "jobs", type, quick: true });
 * ```
 */
import { exit_if_name_in_use } from "@/utils/name_in_use";
import { join } from "@/utils/path";
import { findQueueType, baseName, queueApp, QueueType } from "@/generators/add_queue";
import { add_queue } from "@/composite/add_queue";
import { AppData } from "@/readers/get_app_data";
import { setUmbrellaDirCache, writeLog } from "@/utils/history_cache";
import { log } from "@/utils/logger";
import { run_command, start_quick_mode } from "@/utils/quick";
import { execute as exec } from "@/runners";

type RunAddQueueArgs = { name: string; type: QueueType; quick?: boolean };

/** Exits when a queue with this name already exists */
const exit_if_queue_taken = (appData: AppData, name: string) => {
  const taken = findQueueType(appData, baseName(name));
  return exit_if_name_in_use(
    taken ? [join(appData.AppDir, queueApp(appData, { name: baseName(name), type: taken }))] : [],
    { label: "Queue", name },
  );
};

/** Generates the queue, fetches deps and logs it */
const generate_queue = (appData: AppData, name: string, type: QueueType) => {
  const { UmbrellaDir } = appData;
  return run_command(async () => {
    await add_queue(appData, { name, type });
    await exec(
      { command: "mix deps.get", dir: UmbrellaDir, env: { ...process.env, SKIP_UI_INSTALL: "1" } },
      "add_queue",
    );
    writeLog(UmbrellaDir, `add_queue_${name}`);
  });
};

/** Adds queue <name> of the given type to the umbrella */
const run_add_queue = async (appData: AppData, { name, type, quick }: RunAddQueueArgs) => {
  const _inUse = exit_if_queue_taken(appData, name),
    { AppNameSnake, UmbrellaDir } = appData,
    _quick = start_quick_mode(AppNameSnake, "add_queue", { quick }),
    _cache = setUmbrellaDirCache(UmbrellaDir),
    _logged = log({ level: 1, color: "GREEN" }, `\n\n Generating ${type}: ${name}\n\n`),
    _added = await generate_queue(appData, name, type);

  log(
    { level: 1, color: "GREEN" },
    `\n\n${type} ${name} generated. Add a worker: immutable -add_worker <name> -queue ${name}\n`,
  );
};

export { run_add_queue };
