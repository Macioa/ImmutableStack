/**
 * The add_api command's operations: port check, quick mode, name check, generation and its log.
 *
 * @module composite/add_api/command
 * @example
 * ```ts
 * import { parse_api_args, run_add_api } from "@/composite/add_api/command";
 * const { apiName, port } = parse_api_args("billing", "4001");
 * await run_add_api(appData, apiName, { port, quick: true });
 * ```
 */
import { exit_if_name_in_use } from "@/utils/name_in_use";
import { join } from "@/utils/path";
import { add_api } from "@/composite/add_api";
import { AppData } from "@/readers/get_app_data";
import { setUmbrellaDirCache, writeLog } from "@/utils/history_cache";
import { log } from "@/utils/logger";
import { run_command, start_quick_mode } from "@/utils/quick";
import { resolve_api_port } from "@/injectors/add_api/inject_api_to_dev_config";

type RunAddApiOptions = { port?: number; quick?: boolean };

// The API name and port from the args, exiting on a port outside 1024-65535
const parse_api_args = (nameArg: string, portArg?: string) => {
  const apiName = nameArg.toLowerCase().replace(/[^a-z0-9_]/g, ""),
    port = portArg ? parseInt(portArg) : undefined;

  if (port && (isNaN(port) || port < 1024 || port > 65535)) {
    console.error(`Invalid port: ${portArg}. Port must be between 1024 and 65535.`);
    process.exit(1);
  }

  return { apiName, port };
};

// Writes the API app <app>_<apiName> and logs what was generated
const run_add_api = async (
  appData: AppData,
  apiName: string,
  { port, quick }: RunAddApiOptions = {},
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

export { parse_api_args, run_add_api };
