/**
 * Points a UI's main.tsx at the shared page base, @components/index.css, instead of its own ./index.css.
 * Runs after inject_display_font and inject_theme, which place their imports before it.
 *
 * @module injectors/init_react/inject_shared_index_css
 * @example
 * ```ts
 * import { inject_shared_index_css } from "@/injectors/init_react/inject_shared_index_css";
 * await inject_shared_index_css(appData, "ui");
 * ```
 */
import path from "path";
import { inject_file, Injection, InjectType } from "../index";
import { ui_dir } from "../shared/app_dirs";
import { AppData } from "../../readers/get_app_data";

const inject_shared_index_css = async (
  { AppNameSnake, AppDir }: AppData,
  uiName: string = "ui",
) => {
  const file = path.join(ui_dir({ AppNameSnake, AppDir }, uiName), "src/main.tsx"),
    injections: Injection[] = [
      [InjectType.REPLACE, /import\s+['"]\.\/index\.css['"];?/, `import "@components/index.css";`],
    ];

  return inject_file({ file, injections }, "inject_shared_index_css");
};

export { inject_shared_index_css };
