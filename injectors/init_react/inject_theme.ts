/**
 * Loads the UI's theme in main.tsx: @theme/active.css, the one theme the THEME setting names.
 *
 * @module injectors/init_react/inject_theme
 * @example
 * ```ts
 * import { inject_theme } from "@/injectors/init_react/inject_theme";
 * await inject_theme(appData, "ui");
 * ```
 */
import path from "path";
import { inject_file, Injection, InjectType } from "../index";
import { ui_dir } from "../shared/app_dirs";
import { AppData } from "../../readers/get_app_data";

const inject_theme = async ({ AppNameSnake, AppDir }: AppData, uiName: string = "ui") => {
  const file = path.join(ui_dir({ AppNameSnake, AppDir }, uiName), "src/main.tsx"),
    injections: Injection[] = [
      [
        InjectType.BEFORE,
        /import\s+['"]\.\/index\.css['"]/,
        `// The theme named by THEME in config/config.exs (VITE_UI_THEME); only this one is bundled.\nimport "@theme/active.css";\n`,
      ],
    ];

  return inject_file({ file, injections }, "inject_theme");
};

export { inject_theme };
