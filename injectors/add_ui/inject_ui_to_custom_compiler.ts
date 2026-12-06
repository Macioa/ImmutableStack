/**
 * Adds a UI to the core app's custom compiler mix task so it is built with the app.
 *
 * @module injectors/add_ui/inject_ui_to_custom_compiler
 * @example
 * ```ts
 * import { inject_ui_to_custom_compiler } from "@/injectors/add_ui/inject_ui_to_custom_compiler";
 * inject_ui_to_custom_compiler(appData, "admin");
 * ```
 */
import path from "path";
import { inject_file, Injection, InjectType } from "../index";
import { AppData } from "@/readers/get_app_data";
import { log } from "@/utils/logger";

const inject_ui_to_custom_compiler = async (appdata: AppData, uiName: string) => {
  const { AppNameSnake, LibDir } = appdata,
    file = path.join(LibDir, "lib/mix/tasks/custom_compiler.ex"),
    injections: Injection[] = [
      [
        InjectType.AFTER,
        /project_uis\s*=\s*\[/,
        `      {"pnpm run build:${uiName}", Path.join([app_path, "./..", "${AppNameSnake}_${uiName}"]) |> Path.expand()},\n`,
      ],
    ];

  log({ level: 2, color: "BLUE" }, `\nAdding ${AppNameSnake}_${uiName} to custom compiler...`);

  return inject_file({ file, injections }, "inject_ui_to_custom_compiler");
};

export { inject_ui_to_custom_compiler };
