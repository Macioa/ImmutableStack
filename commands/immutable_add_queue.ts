import { exit_if_name_in_use } from "@/utils/name_in_use";
import { join } from "@/utils/path";
import { findQueueType, baseName, queueApp } from "@/generators/add_queue";
import { exitOnError } from "@/utils/exit";
import { add_queue } from "@/composite/add_queue";
import { QueueType } from "@/generators/add_queue";
import { getAppData, AppData } from "@/readers/get_app_data";
import { setUmbrellaDirCache, writeLog } from "@/utils/history_cache";
import { log, setLogLevel } from "@/utils/logger";
import { applyPinnedVersions } from "@/utils/versions";
import { parseFlags, positionalArgs } from "@/utils/flags";
import { run_command, start_quick_mode } from "@/utils/quick";
import { execute as exec } from "@/runners";

setLogLevel(3);
applyPinnedVersions(__dirname);

const TYPES: Record<string, QueueType> = {
  "-queue": "queue",
  "-pubsub": "pub_sub",
  "-logstream": "logstream",
};
const USAGE = "Usage: immutable -add_queue <queue_name> [-queue | -pubsub | -logstream] [-quick]";

const toName = (arg = "") => arg.toLowerCase().replace(/[^a-z0-9_]/g, "");

type QueueArgs = { name: string; type: QueueType; quick?: boolean };

const add_queue_to_app = async (appData: AppData, { name, type, quick }: QueueArgs) => {
  const taken = findQueueType(appData, baseName(name)),
    _inUse = exit_if_name_in_use(
      taken ? [join(appData.AppDir, queueApp(appData, { name: baseName(name), type: taken }))] : [],
      { label: "Queue", name },
    ),
    { AppNameSnake, UmbrellaDir } = appData,
    _quick = start_quick_mode(AppNameSnake, "add_queue", { quick }),
    _cache = setUmbrellaDirCache(UmbrellaDir),
    _logged = log({ level: 1, color: "GREEN" }, `\n\n Generating ${type}: ${name}\n\n`);

  await run_command(async () => {
    await add_queue(appData, { name, type });
    await exec(
      { command: "mix deps.get", dir: UmbrellaDir, env: { ...process.env, SKIP_UI_INSTALL: "1" } },
      "add_queue",
    );
    writeLog(UmbrellaDir, `add_queue_${name}`);
  });

  log(
    { level: 1, color: "GREEN" },
    `\n\n${type} ${name} generated. Add a worker: immutable -add_worker <name> -queue ${name}\n`,
  );
};

const find_app_and_add_queue = async (args: QueueArgs) => {
  const appData = (await getAppData()) as AppData;
  if (!appData)
    return (
      console.error(
        "Could not find umbrella project. Please run this command from the umbrella root directory.",
      ),
      process.exit(1)
    );
  return add_queue_to_app(appData, args);
};

const main = async () => {
  const argv = process.argv.slice(2),
    { quick } = parseFlags(argv),
    [name] = positionalArgs(argv)
      .filter((arg) => !(arg in TYPES))
      .map(toName),
    type = argv.map((arg) => TYPES[arg]).find(Boolean) || "queue";
  if (!name)
    return (
      console.error(
        `${USAGE}\nExample: immutable -add_queue emails\nExample: immutable -add_queue user_created -pubsub`,
      ),
      process.exit(1)
    );
  return find_app_and_add_queue({ name, type, quick });
};

main().catch(exitOnError);
