import { exit_if_name_in_use } from "@/utils/name_in_use";
import { join } from "@/utils/path";
import { exitOnError } from "@/utils/exit";
import { add_api } from "@/composite/add_api";
import { getAppData, AppData } from "@/readers/get_app_data";
import { setUmbrellaDirCache, writeLog } from "@/utils/history_cache";
import { log, setLogLevel } from "@/utils/logger";
import { applyPinnedVersions } from "@/utils/versions";
import { parseFlags, positionalArgs } from "@/utils/flags";
import { run_command, start_quick_mode } from "@/utils/quick";
import { resolve_api_port } from "@/injectors/add_api/inject_api_to_dev_config";

setLogLevel(3);
applyPinnedVersions(__dirname);

// Writes the API app once the project and its name are known
const generate_api = async (
  appData: AppData,
  { apiName, port, quick }: { apiName: string; port?: number; quick?: boolean },
) => {
  const { AppNameSnake, UmbrellaDir } = appData,
    _quickMode = start_quick_mode(AppNameSnake, "add_api", { quick }),
    apiAppName = `${AppNameSnake}_${apiName}`,
    _inUse = exit_if_name_in_use([join(appData.AppDir, apiAppName)], {
      label: "API",
      name: apiName,
    }),
    _start = log(
      { level: 1, color: "GREEN" },
      `\n\n Generating Web API: ${apiAppName}${port ? ` on port ${port}` : ""}\n\n`,
    ),
    apiNameCamel = apiName
      .replace(/_([a-z])/g, (g) => g[1].toUpperCase())
      .replace(/^./, (g) => g.toUpperCase()),
    apiAppData = resolve_api_port({
      ...appData,
      ApiNameSnake: apiName,
      ApiNameCamel: `${apiNameCamel}Web`,
      ApiPort: port,
    });

  setUmbrellaDirCache(UmbrellaDir);

  await run_command(async () => {
    await add_api(apiAppData);
    writeLog(UmbrellaDir, `add_api_${apiName}`);
  });

  log(
    { level: 1, color: "GREEN" },
    `\n\nWeb API Generation Complete.\n\nGenerated ${apiAppName}\n`,
  );
};

// Loads the umbrella project, exiting when run outside one
const load_project = async (options: { apiName: string; port?: number; quick?: boolean }) => {
  const appData = (await getAppData()) as AppData;
  if (!appData) {
    console.error(
      "Could not find umbrella project. Please run this command from the umbrella root directory.",
    );
    process.exit(1);
  }
  return generate_api(appData, options);
};

// Validates the API name and port arguments
const parse_api_args = (args: string[], { quick }: { quick?: boolean } = {}) => {
  const apiName = args[0].toLowerCase().replace(/[^a-z0-9_]/g, ""),
    port = args[1] ? parseInt(args[1]) : undefined;

  if (port && (isNaN(port) || port < 1024 || port > 65535)) {
    console.error(`Invalid port: ${args[1]}. Port must be between 1024 and 65535.`);
    process.exit(1);
  }

  return load_project({ apiName, port, quick });
};

const main = async () => {
  const argv = process.argv.slice(2),
    { quick } = parseFlags(argv),
    args = positionalArgs(argv);

  if (args.length < 1) {
    console.error("Usage: immutable -add_api <api_name> [port] [-quick]");
    console.error("Example: immutable -add_api web2");
    console.error("Example: immutable -add_api admin 5000");
    process.exit(1);
  }

  return parse_api_args(args, { quick });
};

main().catch(exitOnError);
