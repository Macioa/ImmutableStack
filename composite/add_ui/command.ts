/**
 * The add_ui command's operations: project lookup, name check, quick mode, the UI build and its log.
 *
 * @module composite/add_ui/command
 * @example
 * ```ts
 * import { requireUiProject, run_add_ui, toUiName } from "@/composite/add_ui/command";
 * const appData = await requireUiProject();
 * await run_add_ui(appData, toUiName("admin"), { quick: true });
 * ```
 */
import { exit_if_name_in_use } from "@/utils/name_in_use";
import { pnpm_install } from "@/runners/install";
import { inject_component_to_config } from "@/injectors/release";
import { sync_docker } from "@/composite/init_docker";
import { write_assets } from "@/assets";
import { gen_gitignore_react } from "@/generators/init_configs/gen_gitignore_react";
import { toUiName } from "@/composite/add_ui/ui_name";
import { build_tool_agnostic_init_tasks_for_add_ui } from "@/composite/add_ui/build_tool_agnostic_init_tasks_for_add_ui";
import { init_react_app_for_add_ui } from "@/composite/add_ui/init_react_app_for_add_ui";
import { add_auth_to_ui, has_auth_ui } from "@/injectors/add_auth";
import { getAppData } from "@/readers/get_app_data";
import { join } from "@/utils/path";
import { log } from "@/utils/logger";
import { run_command, start_quick_mode } from "@/utils/quick";
import { timed } from "@/utils/profile";
import { uses_dep_cache } from "@/utils/dep_cache";

type UiAppData = NonNullable<Awaited<ReturnType<typeof getAppData>>>;

/** The umbrella project's AppData, or add_ui's mix.exs error and exit when run outside one */
const requireUiProject = async (): Promise<UiAppData> => {
  const AppData = await getAppData();

  if (!AppData) {
    console.error(
      "Error: Could not find mix.exs in current directory.\n" +
        "Please run this command from the root of your Phoenix umbrella project.",
    );
    process.exit(1);
  }

  return AppData;
};

const installUiDeps = (UmbrellaDir: string) => {
  log(
    { level: 2, color: "BLUE" },
    `\n\n Installing React dependencies from centralized apps/package.json...\n\n`,
  );
  return timed("pnpm install", () => pnpm_install(`${UmbrellaDir}/apps`, "add_ui"));
};

const buildUi = async (AppData: UiAppData, uiName: string, { cached }: { cached: boolean }) => {
  const { AppNameSnake, UmbrellaDir } = AppData,
    _react = await timed("scaffold + configure ui", () =>
      init_react_app_for_add_ui(AppData, uiName, { offline: cached }),
    ),
    _assets = await timed("assets", () => write_assets(AppData, uiName)),
    _build_tools = await timed("ui build tools", () =>
      build_tool_agnostic_init_tasks_for_add_ui(AppData, uiName),
    ),
    _gitignore = await gen_gitignore_react(AppData, uiName),
    _uiReleasableLikeAnyComponent = await inject_component_to_config(AppData, {
      name: uiName,
      app: `${AppNameSnake}_${uiName}`,
    }),
    _docker = await sync_docker(AppData),
    _deps = await installUiDeps(UmbrellaDir),
    _signInMenuIfProjectHasAuth = await timed("auth ui wiring", async () =>
      has_auth_ui(AppData)
        ? await add_auth_to_ui(join(AppData.AppDir, `${AppNameSnake}_${uiName}`), AppData)
        : [],
    );
};

/** The admin UI is the auth app's LiveDashboard Admin tab, so add_ui admin writes no React app */
const pointToAdminDashboard = (AppData: UiAppData) =>
  log(
    { level: 1, color: "GREEN" },
    has_auth_ui(AppData)
      ? "\n\n The admin UI is the Admin tab of the auth app's LiveDashboard: /dev/dashboard/admin\n\n"
      : "\n\n The admin UI is the Admin tab of the auth app's LiveDashboard. Run immutable -add_auth, then open /dev/dashboard/admin\n\n",
  );

/** Adds UI <app>_<uiName> to the umbrella and logs what was added */
const run_add_ui = async (AppData: UiAppData, uiName: string, { quick }: { quick: boolean }) => {
  if (uiName === "admin_ui") return pointToAdminDashboard(AppData);
  const { AppNameSnake } = AppData,
    _inUse = exit_if_name_in_use([join(AppData.AppDir, `${AppNameSnake}_${uiName}`)], {
      label: "UI",
      name: uiName,
    }),
    _quick = start_quick_mode(AppNameSnake, "add_ui", { quick }),
    reuseDepCacheForAssetsAndVite = uses_dep_cache(AppData),
    _start = log({ level: 1, color: "GREEN" }, `\n\n Adding new UI: ${AppNameSnake}_${uiName}\n\n`),
    _run = await run_command(() =>
      buildUi(AppData, uiName, { cached: reuseDepCacheForAssetsAndVite }),
    );

  log({ level: 2, color: "GREEN" }, `\n\nNew UI added: ${AppNameSnake}_${uiName}\n\n`);
};

export { requireUiProject, run_add_ui, toUiName };
