import { exit_if_name_in_use } from "@/utils/name_in_use";
import { exitOnError } from "@/utils/exit";
import { add_db } from "@/composite/add_db";
import { getAppData, AppData } from "@/readers/get_app_data";
import { setUmbrellaDirCache, writeLog } from "@/utils/history_cache";
import { log, setLogLevel } from "@/utils/logger";
import { applyPinnedVersions } from "@/utils/versions";
import { parseFlags, positionalArgs } from "@/utils/flags";
import { run_command, start_quick_mode } from "@/utils/quick";
import { dbNames } from "@/utils/db_names";

setLogLevel(3);
applyPinnedVersions(__dirname);

const USAGE = [
  "Usage: immutable -add_db <name> [-time_series] [-vector] [-quick]",
  "Example: immutable -add_db events -time_series      # <app>_events_db holding <App>.EventsRepo",
  "Example: immutable -add_db search -vector",
  "Example: immutable -add_db analytics -time_series -vector",
];

type AddDbOptions = Pick<ReturnType<typeof parseFlags>, "quick" | "aspects">;

const addDbNamed = async (appData: AppData, nameArg: string, { quick, aspects }: AddDbOptions) => {
  const name = nameArg.toLowerCase().replace(/[^a-z0-9_]/g, ""),
    { AppNameSnake, UmbrellaDir } = appData,
    { OtpApp, Repo, DbDir } = dbNames(appData, name, aspects);
  exit_if_name_in_use([DbDir], { label: "Database", name });
  start_quick_mode(AppNameSnake, "add_db", { quick });
  setUmbrellaDirCache(UmbrellaDir);

  log({ level: 1, color: "GREEN" }, `\n\n Adding database ${OtpApp}\n\n`);

  await run_command(async () => {
    await add_db(appData, name, { aspects });
    writeLog(UmbrellaDir, `add_db_${name}`);
  });

  log(
    { level: 1, color: "GREEN" },
    `\n\nDatabase added: ${OtpApp} holding ${Repo}.\nRun mix deps.get, then mix ecto.create && mix ecto.migrate.\n`,
  );
};

const addDbFromUmbrella = async (nameArg: string, options: AddDbOptions) => {
  const appData = (await getAppData()) as AppData;
  if (!appData) {
    console.error(
      "Could not find umbrella project. Please run this command from the umbrella root directory.",
    );
    process.exit(1);
  }

  return addDbNamed(appData, nameArg, options);
};

const main = async () => {
  const argv = process.argv.slice(2),
    { quick, aspects } = parseFlags(argv),
    [nameArg] = positionalArgs(argv);

  if (!nameArg) {
    USAGE.forEach((line) => console.error(line));
    process.exit(1);
  }

  return addDbFromUmbrella(nameArg, { quick, aspects });
};

main().catch(exitOnError);
