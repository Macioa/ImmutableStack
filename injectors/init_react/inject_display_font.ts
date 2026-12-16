/**
 * Adds the Cinzel display font import to a UI's main.tsx, as a stand-in for Copperplate where it is not installed.
 *
 * @module injectors/init_react/inject_display_font
 * @example
 * ```ts
 * import { inject_display_font } from "@/injectors/init_react/inject_display_font";
 * await inject_display_font(appData, "ui");
 * ```
 */
import path from "path";
import { inject_file, Injection, InjectType } from "../index";
import { ui_dir } from "../shared/app_dirs";
import { AppData } from "../../readers/get_app_data";

/**
 * Cinzel stands in for Copperplate where it is not installed (Linux, Android, Windows without Office).
 * Browsers only download it when the display font stack reaches it.
 */
const inject_display_font = async ({ AppNameSnake, AppDir }: AppData, uiName: string = "ui") => {
  const file = path.join(ui_dir({ AppNameSnake, AppDir }, uiName), "src/main.tsx"),
    injections: Injection[] = [
      [
        InjectType.BEFORE,
        /import\s+['"]\.\/index\.css['"]/,
        `// Display font fallback for systems without Copperplate; only downloaded when used.\nimport "@fontsource/cinzel/latin-700.css";\n`,
      ],
    ];

  return inject_file({ file, injections }, "inject_display_font");
};

export { inject_display_font };
