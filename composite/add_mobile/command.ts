/**
 * The add_mobile command's operations: name check, quick mode, generation, auth wiring and its log.
 *
 * @module composite/add_mobile/command
 * @example
 * ```ts
 * import { run_add_mobile } from "@/composite/add_mobile/command";
 * await run_add_mobile(appData, "driver", { quick: true });
 * ```
 */
import { add_mobile } from "@/composite/add_mobile";
import { AppData } from "@/readers/get_app_data";
import { setUmbrellaDirCache, writeLog } from "@/utils/history_cache";
import { log } from "@/utils/logger";
import { run_command, start_quick_mode } from "@/utils/quick";
import { uses_dep_cache } from "@/utils/dep_cache";
import { mobileNames } from "@/utils/mobile_names";
import { exit_if_name_in_use } from "@/utils/name_in_use";
import { add_auth_to_ui, has_auth_ui } from "@/injectors/add_auth";

/**
 * Adds mobile app <app>_mobile (or <app>_<name>_mobile) to the umbrella and logs how to run it
 */
const run_add_mobile = async (
  appData: AppData,
  nameArg: string,
  { quick }: { quick?: boolean } = {},
) => {
  const { AppNameSnake, UmbrellaDir } = appData,
    { app, name, dir } = mobileNames(appData, nameArg),
    appDataWithThisMobile = { ...appData, MobileDirs: [...appData.MobileDirs, dir] },
    _inUse = exit_if_name_in_use([dir], { label: "Mobile app", name }),
    _quick = start_quick_mode(AppNameSnake, "add_mobile", { quick }),
    _cache = setUmbrellaDirCache(UmbrellaDir),
    _logged = log({ level: 1, color: "GREEN" }, `\n\n Adding mobile app ${app}\n\n`);

  await run_command(async () => {
    await add_mobile(appData, nameArg, { offline: uses_dep_cache(appData) });
    has_auth_ui(appData) && (await add_auth_to_ui(dir, appDataWithThisMobile));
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

export { run_add_mobile };
