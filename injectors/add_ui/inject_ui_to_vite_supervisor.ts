/**
 * Appends a UI name to the Vite supervisor's @ui_names list, unless it is already there.
 *
 * @module injectors/add_ui/inject_ui_to_vite_supervisor
 * @example
 * ```ts
 * import { inject_ui_to_vite_supervisor } from "@/injectors/add_ui/inject_ui_to_vite_supervisor";
 * inject_ui_to_vite_supervisor(appData, "admin");
 * ```
 */
import path from "path";
import { inject_file, Injection, InjectType } from "../index";
import { AppData } from "../../readers/get_app_data";
import { log } from "../../utils/logger";

/** Appends uiName to the @ui_names array, unless it is already there */
const appendToUiNames = (content: string, uiName: string) => {
  const match = content.match(/\@ui_names \[([^\]]*)\]/),
    existingUIs = match?.[1] || "",
    newUIs = existingUIs ? `${existingUIs}, "${uiName}"` : `"${uiName}"`;
  if (!match || existingUIs.includes(uiName)) return content;
  return content.replace(/\@ui_names \[([^\]]*)\]/, `@ui_names [${newUIs}]`);
};

const inject_ui_to_vite_supervisor = async (appdata: AppData, uiName: string) => {
  const { AppNameSnake, AppNameCamel: _AppNameCamel, AppDir } = appdata,
    file = path.join(AppDir, `${AppNameSnake}/lib/mix/processes/vite_dev_supervisor.ex`),
    injections: Injection[] = [
      [
        InjectType.REPLACE,
        /\@ui_names \[([^\]]*)\]/,
        (content: string) => appendToUiNames(content, uiName),
      ],
    ];

  log({ level: 2, color: "BLUE" }, `\nAdding ${AppNameSnake}_${uiName} to Vite supervisor...`);

  return inject_file({ file, injections }, "inject_ui_to_vite_supervisor");
};

export { inject_ui_to_vite_supervisor };
