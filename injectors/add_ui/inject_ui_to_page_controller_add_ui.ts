/**
 * Adds a UI action to the page controller for add_ui, reusing the shared page controller injection.
 *
 * @module injectors/add_ui/inject_ui_to_page_controller_add_ui
 * @example
 * ```ts
 * import { inject_ui_to_page_controller_add_ui } from "@/injectors/add_ui/inject_ui_to_page_controller_add_ui";
 * inject_ui_to_page_controller_add_ui(appData, "admin");
 * ```
 */
import { AppData } from "../../readers/get_app_data";
import { inject_ui_to_page_controller } from "./inject_ui_to_page_controller";

const inject_ui_to_page_controller_add_ui = async (appdata: AppData, uiName: string) =>
  inject_ui_to_page_controller(appdata, uiName, {
    process: " (add_ui process)",
    caller: "inject_ui_to_page_controller_add_ui",
  });

export { inject_ui_to_page_controller_add_ui };
