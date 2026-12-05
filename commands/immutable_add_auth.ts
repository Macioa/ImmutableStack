import { join } from "@/utils/path";
import { basename } from "path";
import { find_mobile_dirs } from "@/injectors/add_auth";
import { exitOnError } from "@/utils/exit";
import { add_auth } from "@/composite/add_auth";
import { getAppData, AppData } from "@/readers/get_app_data";
import { setUmbrellaDirCache, writeLog } from "@/utils/history_cache";
import { log, setLogLevel } from "@/utils/logger";
import { applyPinnedVersions } from "@/utils/versions";
import { parseFlags, positionalArgs } from "@/utils/flags";
import { run_command, start_quick_mode } from "@/utils/quick";
import { resolve_api_port } from "@/injectors/add_api/inject_api_to_dev_config";

setLogLevel(3);
applyPinnedVersions(__dirname);

const USAGE = [
  "Usage: immutable -add_auth [ui ...] [port] [-quick]",
  "Example: immutable -add_auth                # every UI",
  "Example: immutable -add_auth admin          # only <app>_admin_ui",
  "Example: immutable -add_auth mobile         # only the mobile app <app>_mobile",
  "Example: immutable -add_auth admin web 5001",
];

// Same naming as add_ui: admin -> admin_ui; mobile apps keep their name: mobile, driver_mobile
const toUiName = (arg: string) => {
  const clean = arg
    .toLowerCase()
    .replace(/[\s-]/g, "_")
    .replace(/[^a-z0-9_]/g, "");
  return clean.endsWith("_ui") || clean === "mobile" || clean.endsWith("_mobile")
    ? clean
    : `${clean}_ui`;
};

const main = async () => {
  const argv = process.argv.slice(2);
  const { quick } = parseFlags(argv);
  const args = positionalArgs(argv);

  // A number is the auth API port; every other argument names a UI (admin or admin_ui)
  const portArg = args.find((arg) => /^\d+$/.test(arg));
  const uiNames = args.filter((arg) => arg !== portArg).map(toUiName);
  const port = portArg ? parseInt(portArg, 10) : undefined;

  if (args.filter((arg) => /^\d+$/.test(arg)).length > 1) {
    USAGE.forEach((line) => console.error(line));
    process.exit(1);
  }

  if (port && (port < 1024 || port > 65535)) {
    console.error(`Invalid port: ${portArg}. Port must be between 1024 and 65535.`);
    process.exit(1);
  }

  const appData = (await getAppData()) as AppData | null;

  if (!appData) {
    console.error(
      "Could not find umbrella project. Please run this command from the umbrella root directory.",
    );
    process.exit(1);
  }

  const { AppNameSnake, UmbrellaDir, AppDir } = appData;
  // Web UIs and mobile apps both take the sign in
  const UiDirs = [...appData.UiDirs, ...find_mobile_dirs(appData)];
  const uiDirs = uiNames.length
    ? uiNames.map((ui) => join(AppDir, `${AppNameSnake}_${ui}`))
    : UiDirs;
  const missing = uiDirs.filter((dir) => !UiDirs.includes(dir));
  if (missing.length) {
    console.error(
      `Unknown UI: ${missing.join(", ")}\nUIs in this project: ${UiDirs.map((dir) => basename(dir)).join(", ") || "none"}`,
    );
    process.exit(1);
  }
  start_quick_mode(AppNameSnake, "add_auth", { quick });
  const apiName = "auth";
  const apiAppName = `${AppNameSnake}_${apiName}`;

  log(
    { level: 1, color: "GREEN" },
    `\n\n Generating Auth API: ${apiAppName}${port ? ` on port ${port}` : ""}\n\n`,
  );

  const apiNameCamel =
    apiName.replace(/_([a-z])/g, (g) => g[1].toUpperCase()).replace(/^./, (g) => g.toUpperCase()) +
    "Web";

  const apiAppData = resolve_api_port({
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

main().catch(exitOnError);
