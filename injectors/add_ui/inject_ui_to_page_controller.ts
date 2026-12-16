/**
 * Adds a UI action to the page controller, using serve_ui when the controller has it.
 *
 * @module injectors/add_ui/inject_ui_to_page_controller
 * @example
 * ```ts
 * import { inject_ui_to_page_controller } from "@/injectors/add_ui/inject_ui_to_page_controller";
 * inject_ui_to_page_controller(appData, "admin");
 * ```
 */
import path from "path";
import { readFileSync } from "fs";
import { inject_file, Injection, InjectType } from "../index";
import { AppData } from "../../readers/get_app_data";
import { log } from "../../utils/logger";
import { uiAction, serveUi, SERVE_UI_MARKER } from "../../generators/init_phoenix/gen_page_handler";

/**
 * Next to index when the controller has serve_ui; a controller generated before serve_ui
 * gets the action and serve_ui before its last end
 */
const pageControllerInjection = (
  file: string,
  { AppNameSnake }: AppData,
  uiName: string,
): Injection =>
  readFileSync(file, "utf8").includes(SERVE_UI_MARKER)
    ? [InjectType.BEFORE, /\n  # The UI's build in priv\/static/, uiAction(uiName, uiName)]
    : [
        InjectType.BEFORE,
        /^end\s*$(?![\s\S]*^end\s*$)/m,
        `${uiAction(uiName, uiName)}\n${serveUi(AppNameSnake)}`,
      ];

const inject_ui_to_page_controller = async (appdata: AppData, uiName: string) => {
  const { AppNameSnake, AppDir } = appdata,
    file = path.join(
      AppDir,
      `${AppNameSnake}_web/lib/${AppNameSnake}_web/controllers/page_controller.ex`,
    ),
    _logged = log(
      { level: 2, color: "BLUE" },
      `\nAdding ${AppNameSnake}_${uiName} route to page controller...`,
    ),
    injections: Injection[] = [pageControllerInjection(file, appdata, uiName)];

  return inject_file({ file, injections }, "inject_ui_to_page_controller");
};

export { inject_ui_to_page_controller, pageControllerInjection };
