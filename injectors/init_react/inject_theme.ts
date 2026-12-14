/**
 * Loads the shared themes in a UI's main.tsx and applies the remembered one before the first render.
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
        `// Every theme's tokens; setTheme("<name>") from @theme/themes switches between them.\nimport "@theme/index.css";\nimport { initTheme } from "@theme/themes";\n`,
      ],
      [InjectType.AFTER, /import\s+App\s+from\s+['"]\.\/App(\.tsx)?['"];?/, `\n\ninitTheme();`],
    ];

  return inject_file({ file, injections }, "inject_theme");
};

export { inject_theme };
