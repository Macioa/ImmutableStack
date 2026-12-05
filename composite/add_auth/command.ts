/**
 * The add_auth command's operations: arg parsing, UI lookup, quick mode, generation and its log.
 *
 * @module composite/add_auth/command
 * @example
 * ```ts
 * import { parse_auth_args, run_add_auth } from "@/composite/add_auth/command";
 * const parsed = parse_auth_args(["ui", "4001"], usage);
 * await run_add_auth(appData, ["ui"], options);
 * ```
 */
import { join } from "@/utils/path";
import { basename } from "path";
import { add_auth } from "@/composite/add_auth";
import { AppData } from "@/readers/get_app_data";
import { setUmbrellaDirCache, writeLog } from "@/utils/history_cache";
import { log } from "@/utils/logger";
import { run_command, start_quick_mode } from "@/utils/quick";
import { exitWithUsage } from "@/utils/command";
import { toCleanSnake } from "@/utils/string";
import { resolve_api_port } from "@/injectors/add_api/inject_api_to_dev_config";

type AuthOptions = { port?: number; quick?: boolean };

// Same naming as add_ui: admin -> admin_ui; mobile apps keep their name: mobile, driver_mobile
const toUiName = (arg: string) => {
  const clean = toCleanSnake(arg);
  return clean.endsWith("_ui") || clean === "mobile" || clean.endsWith("_mobile")
    ? clean
    : `${clean}_ui`;
};

// A number is the auth API port; every other argument names a UI (admin or admin_ui).
// Exits on more than one port or a port outside 1024-65535
const parse_auth_args = (args: string[], usage: string[]) => {
  const portArg = args.find((arg) => /^\d+$/.test(arg)),
    uiNames = args.filter((arg) => arg !== portArg).map(toUiName),
    port = portArg ? parseInt(portArg, 10) : undefined;

  if (args.filter((arg) => /^\d+$/.test(arg)).length > 1) exitWithUsage(usage);

  if (port && (port < 1024 || port > 65535)) {
    console.error(`Invalid port: ${portArg}. Port must be between 1024 and 65535.`);
    process.exit(1);
  }

  return { uiNames, port };
};

// Resolves the named UIs to their dirs, exiting on an unknown one
const resolve_ui_dirs = (appData: AppData, uiNames: string[]) => {
  const { AppNameSnake, AppDir } = appData,
    webAndMobileUiDirsTakingSignIn = [...appData.UiDirs, ...appData.MobileDirs],
    uiDirs = uiNames.length
      ? uiNames.map((ui) => join(AppDir, `${AppNameSnake}_${ui}`))
      : webAndMobileUiDirsTakingSignIn,
    missing = uiDirs.filter((dir) => !webAndMobileUiDirsTakingSignIn.includes(dir));
  if (missing.length) {
    console.error(
      `Unknown UI: ${missing.join(", ")}\nUIs in this project: ${webAndMobileUiDirsTakingSignIn.map((dir) => basename(dir)).join(", ") || "none"}`,
    );
    process.exit(1);
  }
  return uiDirs;
};

// Generates the auth API and wires sign in into the chosen UIs
const generate_auth = async (
  appData: AppData,
  { uiDirs, port, quick }: AuthOptions & { uiDirs: string[] },
) => {
  const { AppNameSnake, UmbrellaDir } = appData,
    _quickMode = start_quick_mode(AppNameSnake, "add_auth", { quick }),
    apiName = "auth",
    apiAppName = `${AppNameSnake}_${apiName}`,
    _start = log(
      { level: 1, color: "GREEN" },
      `\n\n Generating Auth API: ${apiAppName}${port ? ` on port ${port}` : ""}\n\n`,
    ),
    apiNameCamel =
      apiName
        .replace(/_([a-z])/g, (g) => g[1].toUpperCase())
        .replace(/^./, (g) => g.toUpperCase()) + "Web",
    apiAppData = resolve_api_port({
      ...appData,
      ApiNameSnake: apiName,
      ApiNameCamel: apiNameCamel,
      ApiPort: port,
    });

  setUmbrellaDirCache(UmbrellaDir);

  await run_command(async () => {
    await add_auth(apiAppData, { uiDirs });
    writeLog(UmbrellaDir, `add_auth_${apiName}`);
  });

  log(
    { level: 1, color: "GREEN" },
    `\n\nAuth API Generation Complete.\n\nGenerated ${apiAppName}\n`,
  );
};

// Adds the auth API to the umbrella and sign in to the named UIs (every UI when none are named)
const run_add_auth = (appData: AppData, uiNames: string[], options: AuthOptions) => {
  const uiDirs = resolve_ui_dirs(appData, uiNames);
  return generate_auth(appData, { uiDirs, ...options });
};

export { parse_auth_args, run_add_auth };
