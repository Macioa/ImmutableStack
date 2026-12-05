import path from "path";
import { inject_file, Injection, InjectType } from "../index";
import { AppData } from "../../readers/get_app_data";
import { log } from "../../utils/logger";
import { uiAction } from "../../generators/init_phoenix/gen_page_handler";

const inject_ui_to_page_controller_add_ui = async (appdata: AppData, uiName: string) => {
  const { AppNameSnake, AppDir } = appdata;
  const file = path.join(AppDir, `${AppNameSnake}_web/lib/${AppNameSnake}_web/controllers/page_controller.ex`);
  
  log(
    { level: 2, color: "BLUE" },
    `\nAdding ${AppNameSnake}_${uiName} route to page controller (add_ui process)...`
  );

  // Before serve_ui, with the other UI actions
  const injections: Injection[] = [[InjectType.BEFORE, /\n  # The UI's build in priv\/static/, uiAction(uiName, uiName)]];

  return inject_file(
    { file, injections },
    "inject_ui_to_page_controller_add_ui"
  );
};

export { inject_ui_to_page_controller_add_ui };
