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
import { existsSync } from "fs";
import { exit_if_name_in_use } from "@/utils/name_in_use";
import { mix_deps_get } from "@/runners/install";
import { join } from "@/utils/path";
import { findQueueType, baseName, queueApp } from "@/generators/add_queue";
import { workerApp, workerModule } from "@/generators/add_worker";
import { add_worker } from "@/composite/add_worker";
import { AppData } from "@/readers/get_app_data";
import { setUmbrellaDirCache, writeLog } from "@/utils/history_cache";
import { log } from "@/utils/logger";
import { run_command, start_quick_mode } from "@/utils/quick";
import { fail, isEnvName } from "@/utils/command";
import { inject_process_on } from "@/injectors/add_worker/inject_process_on";
import {
  FUNCTION_PROCESS_ON,
  get_queue_entries,
  type FunctionProcessOn,
} from "@/readers/get_process_on";

type RunAddWorkerOptions = { queue?: string; quick: boolean; processOn?: string; env?: string };

type ProcessOnArgs = { processOn?: string; env?: string };

/** Why -process_on and -env can't be used together as given, undefined when they can */
const processOnProblem = ({ processOn, env }: ProcessOnArgs, usage: string[]) =>
  [
    { wrong: !processOn || !isEnvName(env), message: usage.join("\n") },
    {
      wrong: !FUNCTION_PROCESS_ON.includes(processOn as FunctionProcessOn),
      message: `-process_on must be one of: ${FUNCTION_PROCESS_ON.join(", ")}`,
    },
  ].find(({ wrong }) => wrong);

/** Both are optional, but each needs the other */
const exit_if_bad_process_on = (args: ProcessOnArgs, usage: string[]) => {
  const given = args.processOn || args.env,
    problem = given ? processOnProblem(args, usage) : undefined;
  return problem ? fail(problem.message) : true;
};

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

/** Where the queue's workers run in env, only when -process_on is given */
const write_process_on = (
  appData: AppData,
  {
    name,
    queue,
    processOn,
    env,
  }: { name: string; queue?: string; processOn?: string; env?: string },
) =>
  processOn && env
    ? inject_process_on(appData, {
        queue: baseName(queue || name),
        processOn: processOn as FunctionProcessOn,
        env,
      })
    : [];

/** Moves an existing worker's queue, changing nothing else: safe to run again */
const move_worker = async (
  appData: AppData,
  name: string,
  { queue, processOn, env }: RunAddWorkerOptions,
) => {
  const module = workerModule(appData, name),
    worked = get_queue_entries(appData).find(({ workerModules }) => workerModules.includes(module)),
    target = queue || worked?.id,
    _written = await write_process_on(appData, { name, queue: target, processOn, env });
  log(
    { level: 1, color: "GREEN" },
    `\n\nWorker ${name}: queue ${baseName(target || name)} runs on ${processOn} in ${env}.\n`,
  );
};

/** Generates the worker, fetches deps and logs it */
const generate_worker = (
  appData: AppData,
  name: string,
  { queue, processOn, env }: Omit<RunAddWorkerOptions, "quick">,
) => {
  const { UmbrellaDir } = appData;
  return run_command(async () => {
    await add_worker(appData, { name, queue });
    await write_process_on(appData, { name, queue, processOn, env });
    await mix_deps_get(UmbrellaDir, "add_worker", { skipUi: true });
    writeLog(UmbrellaDir, `add_worker_${name}`);
  });
};

/** Generates worker <name> in the umbrella, for -queue or with its own queue */
const create_worker = async (
  appData: AppData,
  name: string,
  { queue, quick, processOn, env }: RunAddWorkerOptions,
) => {
  const { AppNameSnake, UmbrellaDir } = appData,
    _free = exit_if_worker_taken(appData, name, queue),
    _quick = start_quick_mode(AppNameSnake, "add_worker", { quick }),
    _cache = setUmbrellaDirCache(UmbrellaDir),
    _start = log(
      { level: 1, color: "GREEN" },
      `\n\n Generating worker: ${name}${queue ? ` for queue ${queue}` : " with its own queue"}\n\n`,
    ),
    _added = await generate_worker(appData, name, { queue, processOn, env });

  log({ level: 1, color: "GREEN" }, `\n\nWorker ${name} generated.\n`);
};

/** Adds worker <name>, or with -process_on moves the queue of one that exists */
const run_add_worker = (appData: AppData, name: string, opts: RunAddWorkerOptions) =>
  opts.processOn && existsSync(join(appData.AppDir, workerApp(appData, name)))
    ? move_worker(appData, name, opts)
    : create_worker(appData, name, opts);

export { run_add_worker, exit_if_bad_process_on };
