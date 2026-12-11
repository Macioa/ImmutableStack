/**
 * The add_db command's operations: checks, quick mode, generation and its log.
 *
 * @module composite/add_db/command
 * @example
 * ```ts
 * import { run_add_db } from "@/composite/add_db/command";
 * await run_add_db(appData, "events", { aspects: ["time_series"], quick: true });
 * ```
 */
import { exit_if_name_in_use } from "@/utils/name_in_use";
import { add_db } from "@/composite/add_db";
import { AppData } from "@/readers/get_app_data";
import { setUmbrellaDirCache, writeLog } from "@/utils/history_cache";
import { log } from "@/utils/logger";
import { run_command, start_quick_mode } from "@/utils/quick";
import { dbNames, DbAspect } from "@/utils/db_names";

type RunAddDbOptions = { quick: boolean; aspects: DbAspect[] };

/** Exits when the database's app dir is taken, then starts quick mode and the umbrella cache */
const prepare_add_db = (appData: AppData, name: string, { quick, aspects }: RunAddDbOptions) => {
  const { AppNameSnake, UmbrellaDir } = appData,
    names = dbNames(appData, name, aspects),
    { DbDir } = names,
    _free = exit_if_name_in_use([DbDir], { label: "Database", name }),
    _quick = start_quick_mode(AppNameSnake, "add_db", { quick }),
    _cache = setUmbrellaDirCache(UmbrellaDir);
  return names;
};

/** Adds database <app>_<name>_db to the umbrella and logs what was added */
const run_add_db = async (appData: AppData, name: string, options: RunAddDbOptions) => {
  const { UmbrellaDir } = appData,
    { aspects } = options,
    { OtpApp, Repo } = prepare_add_db(appData, name, options),
    _start = log({ level: 1, color: "GREEN" }, `\n\n Adding database ${OtpApp}\n\n`),
    _added = await run_command(async () => {
      await add_db(appData, name, { aspects });
      writeLog(UmbrellaDir, `add_db_${name}`);
    });

  log(
    { level: 1, color: "GREEN" },
    `\n\nDatabase added: ${OtpApp} holding ${Repo}.\nRun mix deps.get, then mix ecto.create && mix ecto.migrate.\n`,
  );
};

export { run_add_db };
