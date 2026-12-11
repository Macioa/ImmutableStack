/**
 * The add_worker command's operations: checks, quick mode, generation, deps and its log.
 *
 * @module composite/add_worker/command
 * @example
 * ```ts
 * import { run_add_worker } from "@/composite/add_worker/command";
 * await run_add_worker(appData, "mailer", { queue: "jobs", quick: true });
 * ```
 */
import { exit_if_name_in_use } from "@/utils/name_in_use";
import { join } from "@/utils/path";
import { findQueueType, baseName, queueApp } from "@/generators/add_queue";
import { workerApp } from "@/generators/add_worker";
import { add_worker } from "@/composite/add_worker";
import { AppData } from "@/readers/get_app_data";
import { setUmbrellaDirCache, writeLog } from "@/utils/history_cache";
import { log } from "@/utils/logger";
import { run_command, start_quick_mode } from "@/utils/quick";
import { execute as exec } from "@/runners";

type RunAddWorkerOptions = { queue?: string; quick: boolean };

/** Exits when the worker's app, or (without -queue) its own queue's app, is taken */
const exit_if_worker_taken = (appData: AppData, name: string, queue?: string) => {
  const _workerFree = exit_if_name_in_use([join(appData.AppDir, workerApp(appData, name))], {
      label: "Worker",
      name,
    }),
    ownQueueNamedAfterWorkerMustBeFree = queue ? undefined : findQueueType(appData, baseName(name));
  return exit_if_name_in_use(
    ownQueueNamedAfterWorkerMustBeFree
      ? [
          join(
            appData.AppDir,
            queueApp(appData, { name: baseName(name), type: ownQueueNamedAfterWorkerMustBeFree }),
          ),
        ]
      : [],
    { label: "Queue (pass -queue to work an existing one)", name },
  );
};

/** Generates the worker, fetches deps and logs it */
const generate_worker = (appData: AppData, name: string, queue?: string) => {
  const { UmbrellaDir } = appData;
  return run_command(async () => {
    await add_worker(appData, { name, queue });
    await exec(
      { command: "mix deps.get", dir: UmbrellaDir, env: { ...process.env, SKIP_UI_INSTALL: "1" } },
      "add_worker",
    );
    writeLog(UmbrellaDir, `add_worker_${name}`);
  });
};

/** Adds worker <name> to the umbrella, for -queue or with its own queue */
const run_add_worker = async (
  appData: AppData,
  name: string,
  { queue, quick }: RunAddWorkerOptions,
) => {
  const { AppNameSnake, UmbrellaDir } = appData,
    _free = exit_if_worker_taken(appData, name, queue),
    _quick = start_quick_mode(AppNameSnake, "add_worker", { quick }),
    _cache = setUmbrellaDirCache(UmbrellaDir),
    _start = log(
      { level: 1, color: "GREEN" },
      `\n\n Generating worker: ${name}${queue ? ` for queue ${queue}` : " with its own queue"}\n\n`,
    ),
    _added = await generate_worker(appData, name, queue);

  log({ level: 1, color: "GREEN" }, `\n\nWorker ${name} generated.\n`);
};

export { run_add_worker };
