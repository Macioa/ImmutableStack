/**
 * The add_api command's operations: port check, quick mode, name check, generation and its log.
 * A trailing _api is dropped, so todo and todo_api both name <app>_todo. A name that would end up
 * as api or web is refused: its <NAME>_URL key would overwrite the main web app's API_URL or WEB_URL.
 *
 * @module composite/add_api/command
 * @example
 * ```ts
 * import { parse_api_args, run_add_api } from "@/composite/add_api/command";
 * const { apiName, port } = parse_api_args("billing", "4001");
 * await run_add_api(appData, apiName, { port, quick: true });
 * ```
 */
import { exit_if_name_in_use, exit_if_name_reserved } from "@/utils/name_in_use";
import { join } from "@/utils/path";
import { toUpperCamel } from "@/utils/string";
import { requirePortInRange, toSnakeName } from "@/utils/command";
import { add_api } from "@/composite/add_api";
import { AppData } from "@/readers/get_app_data";
import { setUmbrellaDirCache, writeLog } from "@/utils/history_cache";
import { log } from "@/utils/logger";
import { run_command, start_quick_mode } from "@/utils/quick";
import { resolve_api_port } from "@/injectors/add_api/inject_api_to_dev_config";

const NAMES_WHOSE_URL_KEY_OVERWRITES_THE_MAIN_APP = ["api", "web"];

const withoutApiSuffix = (name: string) => name.replace(/_api$/, "");

type RunAddApiOptions = { port?: number; quick?: boolean };

/** The API name and port from the args, exiting on a port outside 1024-65535 */
const parse_api_args = (nameArg: string, portArg?: string) => {
  const apiName = withoutApiSuffix(toSnakeName(nameArg)),
    port = requirePortInRange(portArg),
    _reserved = exit_if_name_reserved({
      label: "API",
      name: apiName,
      reserved: NAMES_WHOSE_URL_KEY_OVERWRITES_THE_MAIN_APP,
    });
  return { apiName, port };
};

/** Writes the API app <app>_<apiName> and logs what was generated */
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
    apiNameCamel = toUpperCamel(apiName),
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
