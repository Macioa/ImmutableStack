import { exit_if_name_in_use } from "@/utils/name_in_use";
import { exitOnError } from "@/utils/exit";
import { inject_component_to_config } from "@/injectors/release";
import { sync_docker } from "@/composite/init_docker";
import { write_assets } from "@/assets";
import { gen_gitignore_react } from "@/generators/init_configs/gen_gitignore_react";
import { build_tool_agnostic_init_tasks_for_add_ui } from "@/composite/add_ui/build_tool_agnostic_init_tasks_for_add_ui";
import { init_react_app_for_add_ui } from "@/composite/add_ui/init_react_app_for_add_ui";
import { add_auth_to_ui, has_auth_ui } from "@/injectors/add_auth";
import { getAppData } from "@/readers/get_app_data";
import { join } from "@/utils/path";
import { execute as exec } from "@/runners";
import { log, setLogLevel } from "@/utils/logger";
import { applyPinnedVersions } from "@/utils/versions";
import { parseFlags, positionalArgs } from "@/utils/flags";
import { run_command, start_quick_mode } from "@/utils/quick";
import { timed } from "@/utils/profile";
import { uses_dep_cache } from "@/utils/dep_cache";

setLogLevel(5);
applyPinnedVersions(__dirname);

const argv = process.argv.slice(2);
const { quick } = parseFlags(argv);
const args = positionalArgs(argv);

type UiAppData = NonNullable<Awaited<ReturnType<typeof getAppData>>>;

const installUiDeps = (UmbrellaDir: string) => {
  log(
    { level: 2, color: "BLUE" },
    `\n\n Installing React dependencies from centralized apps/package.json...\n\n`,
  );
  return timed("pnpm install", () =>
    exec(
      {
        command: `pnpm install`,
        dir: `${UmbrellaDir}/apps`,
      },
      "add_ui",
    ),
  );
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
    // The UI is a component like the rest: mix release <uiName>, or with web
    _component = await inject_component_to_config(AppData, {
      name: uiName,
      app: `${AppNameSnake}_${uiName}`,
    }),
    _docker = await sync_docker(AppData),
    _deps = await installUiDeps(UmbrellaDir),
    // Projects that already ran add_auth get the sign in menu in the new UI too
    _auth = await timed("auth ui wiring", async () =>
      has_auth_ui(AppData)
        ? await add_auth_to_ui(join(AppData.AppDir, `${AppNameSnake}_${uiName}`), AppData)
        : [],
    );
};

const addUi = async (AppData: UiAppData, uiName: string) => {
  const { AppNameSnake } = AppData,
    _inUse = exit_if_name_in_use([join(AppData.AppDir, `${AppNameSnake}_${uiName}`)], {
      label: "UI",
      name: uiName,
    }),
    _quick = start_quick_mode(AppNameSnake, "add_ui", { quick }),
    // Projects initialized with -cache reuse the cache for assets and create-vite
    cached = uses_dep_cache(AppData),
    _start = log({ level: 1, color: "GREEN" }, `\n\n Adding new UI: ${AppNameSnake}_${uiName}\n\n`),
    _run = await run_command(() => buildUi(AppData, uiName, { cached }));

  log({ level: 2, color: "GREEN" }, `\n\nNew UI added: ${AppNameSnake}_${uiName}\n\n`);
};

async function main() {
  if (args.length < 1) {
    console.error(
      "Usage: immutable -add_ui <ui_name> [-quick]\n\nExample: immutable -add_ui admin (creates <app>_admin_ui)",
    );
    process.exit(1);
  }

  // Every UI's name ends in _ui: add_ui admin creates <app>_admin_ui (component admin_ui)
  const cleanName = args[0]
      .toLowerCase()
      .replace(/[\s-]/g, "_")
      .replace(/[^a-z0-9_]/g, ""),
    uiName = cleanName.endsWith("_ui") ? cleanName : `${cleanName}_ui`,
    AppData = await getAppData();

  if (!AppData) {
    console.error(
      "Error: Could not find mix.exs in current directory.\n" +
        "Please run this command from the root of your Phoenix umbrella project.",
    );
    process.exit(1);
  }

  return addUi(AppData, uiName);
}

main().catch(exitOnError);
