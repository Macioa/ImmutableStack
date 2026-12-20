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

/** serve_ui, with the comment that controllers generated before its moduledoc described it have above it */
const SERVE_UI_WITH_OLDER_COMMENT =
  /\n(?:  # The UI's build in priv\/static[^\n]*\n(?:  #[^\n]*\n)*)?  defp serve_ui\(conn, ui\) do/;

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
    ? [InjectType.BEFORE, SERVE_UI_WITH_OLDER_COMMENT, uiAction(uiName, uiName)]
    : [
        InjectType.BEFORE,
        /^end\s*$(?![\s\S]*^end\s*$)/m,
        `${uiAction(uiName, uiName)}\n${serveUi(AppNameSnake)}`,
      ];

const inject_ui_to_page_controller = async (
  appdata: AppData,
  uiName: string,
  {
    process = "",
    caller = "inject_ui_to_page_controller",
  }: { process?: string; caller?: string } = {},
) => {
  const { AppNameSnake, AppDir } = appdata,
    file = path.join(
      AppDir,
      `${AppNameSnake}_web/lib/${AppNameSnake}_web/controllers/page_controller.ex`,
    ),
    _logged = log(
      { level: 2, color: "BLUE" },
      `\nAdding ${AppNameSnake}_${uiName} route to page controller${process}...`,
    ),
    injections: Injection[] = [pageControllerInjection(file, appdata, uiName)];

  return inject_file({ file, injections }, caller);
};

export { inject_ui_to_page_controller };
