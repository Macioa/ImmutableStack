/**
 * Adds a UI's route to the web router.
 *
 * @module injectors/add_ui/inject_ui_to_router
 * @example
 * ```ts
 * import { inject_ui_to_router } from "@/injectors/add_ui/inject_ui_to_router";
 * inject_ui_to_router(appData, "admin");
 * ```
 */
import path from "path";
import { inject_file, Injection, InjectType } from "../index";
import { AppData } from "../../readers/get_app_data";
import { log } from "../../utils/logger";

const inject_ui_to_router = async (appdata: AppData, uiName: string) => {
  const { AppNameSnake, AppNameCamel: _AppNameCamel, AppDir } = appdata,
    file = path.join(AppDir, `${AppNameSnake}_web/lib/${AppNameSnake}_web/router.ex`),
    injections: Injection[] = [
      [
        InjectType.AFTER,
        /get\("\/", PageController, :index\)/,
        `\n    get("/${uiName}", PageController, :${uiName})`,
      ],
    ];

  log({ level: 2, color: "BLUE" }, `\nAdding ${AppNameSnake}_${uiName} route to router...`);

  return inject_file({ file, injections }, "inject_ui_to_router");
};

export { inject_ui_to_router };
