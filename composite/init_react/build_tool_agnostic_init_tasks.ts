/**
 * Runs the build-tool independent setup tasks (package.json, formatter and config files) for the React UI.
 *
 * @module composite/init_react/build_tool_agnostic_init_tasks
 * @example
 * ```ts
 * import { build_tool_agnostic_init_tasks } from "@/composite/init_react/build_tool_agnostic_init_tasks";
 * await build_tool_agnostic_init_tasks(appData, "ui");
 * ```
 */
import { gen_apps_oxfmt_config } from "../../generators/init_react/gen_apps_oxfmt_config";
import { gen_apps_typedoc_config } from "../../generators/init_react/gen_apps_typedoc_config";
import { gen_apps_pnpm_workspace } from "../../generators/init_react/gen_apps_pnpm_workspace";
import { gen_apps_package_json } from "../../generators/init_react/gen_apps_package_json";
import { inject_ui_package_minimal } from "../../injectors/init_react/inject_ui_package_minimal";
import { shared_ui_tasks } from "./shared_ui_tasks";
import { AppData } from "../../readers/get_app_data";

const build_tool_agnostic_init_tasks = async (appdata: AppData, uiName: string = "ui") => {
  const formatterConfigBeforeFormattingTasks = await gen_apps_oxfmt_config(appdata),
    tasks = await Promise.all([
      gen_apps_package_json(appdata),
      gen_apps_pnpm_workspace(appdata),
      gen_apps_typedoc_config(appdata),
      inject_ui_package_minimal(appdata, uiName),
      ...(await shared_ui_tasks(appdata, uiName)),
    ]).catch(console.error);

  return [formatterConfigBeforeFormattingTasks, tasks].flat();
};

export { build_tool_agnostic_init_tasks };
