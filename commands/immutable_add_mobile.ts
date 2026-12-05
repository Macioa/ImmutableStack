import { exitOnError } from "@/utils/exit";
import { add_mobile } from "@/composite/add_mobile";
import { getAppData, AppData } from "@/readers/get_app_data";
import { setUmbrellaDirCache, writeLog } from "@/utils/history_cache";
import { log, setLogLevel } from "@/utils/logger";
import { applyPinnedVersions } from "@/utils/versions";
import { parseFlags, positionalArgs } from "@/utils/flags";
import { run_command, start_quick_mode } from "@/utils/quick";
import { uses_dep_cache } from "@/utils/dep_cache";
import { mobileNames } from "@/utils/mobile_names";
import { exit_if_name_in_use } from "@/utils/name_in_use";
import { add_auth_to_ui, has_auth_ui } from "@/injectors/add_auth";

setLogLevel(3);
applyPinnedVersions(__dirname);

const USAGE = [
  "Usage: immutable -add_mobile [name] [-quick]",
  "Example: immutable -add_mobile             # <app>_mobile (component mobile)",
  "Example: immutable -add_mobile driver      # <app>_driver_mobile (component driver_mobile)",
];

const find_app_and_add_mobile = async (nameArg: string, { quick }: { quick?: boolean } = {}) => {
  const appData = (await getAppData()) as AppData;
  if (!appData) {
    console.error(
      "Could not find umbrella project. Please run this command from the umbrella root directory.",
    );
    process.exit(1);
  }
  return add_mobile_to_app(appData, nameArg, { quick });
};

const add_mobile_to_app = async (
  appData: AppData,
  nameArg: string,
  { quick }: { quick?: boolean } = {},
) => {
  const { AppNameSnake, UmbrellaDir } = appData,
    { app, name, dir } = mobileNames(appData, nameArg),
    _inUse = exit_if_name_in_use([dir], { label: "Mobile app", name }),
    _quick = start_quick_mode(AppNameSnake, "add_mobile", { quick }),
    _cache = setUmbrellaDirCache(UmbrellaDir),
    _logged = log({ level: 1, color: "GREEN" }, `\n\n Adding mobile app ${app}\n\n`);

  await run_command(async () => {
    await add_mobile(appData, nameArg, { offline: uses_dep_cache(appData) });
    // Projects that already ran add_auth get the sign in panel in the new app too
    has_auth_ui(appData) && (await add_auth_to_ui(dir, appData));
    writeLog(UmbrellaDir, `add_mobile_${name}`);
  });

  log(
    { level: 1, color: "GREEN" },
    [
      `\n\nMobile app added: apps/${app} (component ${name}).`,
      `  cd apps && pnpm start:${name}           # Expo dev server: a (Android), w (web)`,
      `  immutable -release prod ${name}         # Android .apk/.aab dockerfile`,
      `  immutable -release prod ${name} ios     # the iOS steps (macOS and Xcode)\n`,
    ].join("\n"),
  );
};

const main = async () => {
  const argv = process.argv.slice(2),
    { quick } = parseFlags(argv),
    [nameArg] = positionalArgs(argv);
  if (nameArg === "-h" || nameArg === "--help") return USAGE.forEach((line) => console.log(line));
  return find_app_and_add_mobile(nameArg, { quick });
};

main().catch(exitOnError);
