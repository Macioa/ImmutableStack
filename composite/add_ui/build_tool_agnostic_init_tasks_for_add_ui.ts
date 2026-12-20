/**
 * Runs the build-tool independent setup tasks (package.json and config files) for a UI added with add_ui.
 *
 * @module composite/add_ui/build_tool_agnostic_init_tasks_for_add_ui
 * @example
 * ```ts
 * import { build_tool_agnostic_init_tasks_for_add_ui } from "@/composite/add_ui/build_tool_agnostic_init_tasks_for_add_ui";
 * await build_tool_agnostic_init_tasks_for_add_ui(appData, "admin");
 * ```
 */
import { gen_update_apps_package_json } from "../../generators/add_ui/gen_update_apps_package_json";
import { inject_ui_package_minimal_for_add_ui } from "../../injectors/add_ui/inject_ui_package_minimal_for_add_ui";
import { inject_ui_to_custom_compiler } from "../../injectors/add_ui/inject_ui_to_custom_compiler";
import { inject_ui_to_custom_formatter } from "../../injectors/add_ui/inject_ui_to_custom_formatter";
import { inject_ui_to_page_controller_add_ui } from "../../injectors/add_ui/inject_ui_to_page_controller_add_ui";
import { inject_ui_to_router } from "../../injectors/add_ui/inject_ui_to_router";
import { inject_ui_static_serving } from "../../injectors/add_ui/inject_ui_static_serving";
import { inject_ui_to_vite_supervisor } from "../../injectors/add_ui/inject_ui_to_vite_supervisor";
import { shared_ui_tasks } from "../init_react/shared_ui_tasks";
import { AppData } from "../../readers/get_app_data";

const build_tool_agnostic_init_tasks_for_add_ui = async (appdata: AppData, uiName: string) => {
  const tasks = await Promise.all([
    gen_update_apps_package_json(appdata, uiName),
    inject_ui_package_minimal_for_add_ui(appdata, uiName),
    inject_ui_to_custom_compiler(appdata, uiName),
    inject_ui_to_custom_formatter(appdata, uiName),
    inject_ui_to_page_controller_add_ui(appdata, uiName),
    inject_ui_to_router(appdata, uiName),
    inject_ui_static_serving(appdata, uiName),
    inject_ui_to_vite_supervisor(appdata, uiName),
    ...(await shared_ui_tasks(appdata, uiName)),
  ]).catch(console.error);

  return [tasks].flat();
};

export { build_tool_agnostic_init_tasks_for_add_ui };
