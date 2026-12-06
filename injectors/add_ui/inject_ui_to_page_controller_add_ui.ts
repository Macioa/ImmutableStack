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
import path from "path";
import { inject_file, Injection } from "../index";
import { AppData } from "../../readers/get_app_data";
import { log } from "../../utils/logger";
import { pageControllerInjection } from "./inject_ui_to_page_controller";

const inject_ui_to_page_controller_add_ui = async (appdata: AppData, uiName: string) => {
  const { AppNameSnake, AppDir } = appdata,
    file = path.join(
      AppDir,
      `${AppNameSnake}_web/lib/${AppNameSnake}_web/controllers/page_controller.ex`,
    ),
    _logged = log(
      { level: 2, color: "BLUE" },
      `\nAdding ${AppNameSnake}_${uiName} route to page controller (add_ui process)...`,
    ),
    injections: Injection[] = [pageControllerInjection(file, appdata, uiName)];

  return inject_file({ file, injections }, "inject_ui_to_page_controller_add_ui");
};

export { inject_ui_to_page_controller_add_ui };
