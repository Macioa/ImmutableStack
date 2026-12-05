import { exit_if_name_in_use } from "@/utils/name_in_use";
import { join } from "@/utils/path";
import { findQueueType, baseName, queueApp } from "@/generators/add_queue";
import { workerApp } from "@/generators/add_worker";
import { exitOnError } from "@/utils/exit";
import { add_worker } from "@/composite/add_worker";
import { getAppData, AppData } from "@/readers/get_app_data";
import { setUmbrellaDirCache, writeLog } from "@/utils/history_cache";
import { log, setLogLevel } from "@/utils/logger";
import { applyPinnedVersions } from "@/utils/versions";
import { parseFlags, positionalArgs } from "@/utils/flags";
import { run_command, start_quick_mode } from "@/utils/quick";
import { execute as exec } from "@/runners";

setLogLevel(3);
applyPinnedVersions(__dirname);

const USAGE = "Usage: immutable -add_worker <worker_name> [-queue <queue_name>] [-quick]";

const toName = (arg = "") => arg.toLowerCase().replace(/[^a-z0-9_]/g, "");

// -queue <name>: the existing queue to work. Without it the worker gets its own queue
const queueArg = (argv: string[]) => {
  const index = argv.indexOf("-queue");
  return index < 0 ? undefined : toName(argv[index + 1]) || undefined;
};

type WorkerOptions = { queue?: string; quick: boolean };

const addWorkerTo = async (appData: AppData, name: string, { queue, quick }: WorkerOptions) => {
  const { AppNameSnake, UmbrellaDir } = appData,
    _workerFree = exit_if_name_in_use([join(appData.AppDir, workerApp(appData, name))], {
      label: "Worker",
      name,
    }),
    // Without -queue the worker makes a queue named after it, so that name must be free too
    ownQueue = queue ? undefined : findQueueType(appData, baseName(name)),
    _queueFree = exit_if_name_in_use(
      ownQueue
        ? [join(appData.AppDir, queueApp(appData, { name: baseName(name), type: ownQueue }))]
        : [],
      { label: "Queue (pass -queue to work an existing one)", name },
    );
  start_quick_mode(AppNameSnake, "add_worker", { quick });
  setUmbrellaDirCache(UmbrellaDir);
  log(
    { level: 1, color: "GREEN" },
    `\n\n Generating worker: ${name}${queue ? ` for queue ${queue}` : " with its own queue"}\n\n`,
  );

  await run_command(async () => {
    await add_worker(appData, { name, queue });
    await exec(
      { command: "mix deps.get", dir: UmbrellaDir, env: { ...process.env, SKIP_UI_INSTALL: "1" } },
      "add_worker",
    );
    writeLog(UmbrellaDir, `add_worker_${name}`);
  });

  log({ level: 1, color: "GREEN" }, `\n\nWorker ${name} generated.\n`);
};

const addWorkerFromUmbrella = async (name: string, options: WorkerOptions) => {
  const appData = (await getAppData()) as AppData;
  if (!appData)
    return (
      console.error(
        "Could not find umbrella project. Please run this command from the umbrella root directory.",
      ),
      process.exit(1)
    );

  return addWorkerTo(appData, name, options);
};

const main = async () => {
  const argv = process.argv.slice(2),
    { quick } = parseFlags(argv),
    queue = queueArg(argv),
    [name] = positionalArgs(argv)
      .filter((arg, index, args) => arg !== "-queue" && args[index - 1] !== "-queue")
      .map(toName);
  if (!name)
    return (
      console.error(
        `${USAGE}\nExample: immutable -add_worker send_email -queue emails\nExample: immutable -add_worker resize_image`,
      ),
      process.exit(1)
    );

  return addWorkerFromUmbrella(name, { queue, quick });
};

main().catch(exitOnError);
