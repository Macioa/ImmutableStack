/**
 * Writes a minimal package.json for a new UI added with add_ui.
 *
 * @module injectors/add_ui/inject_ui_package_minimal_for_add_ui
 * @example
 * ```ts
 * import { inject_ui_package_minimal_for_add_ui } from "@/injectors/add_ui/inject_ui_package_minimal_for_add_ui";
 * inject_ui_package_minimal_for_add_ui(appData, "admin");
 * ```
 */
import path from "path";
import { writeFile } from "fs/promises";
import { AppData } from "../../readers/get_app_data";
import { log } from "../../utils/logger";
import { linkNodeModulesScript } from "../../utils/os_adapter";

const inject_ui_package_minimal_for_add_ui = async (appdata: AppData, uiName: string) => {
  const { AppNameSnake, AppDir } = appdata,
    UiDir = path.join(AppDir, `${AppNameSnake}_${uiName}`),
    file = path.join(UiDir, "package.json"),
    appsNodeModulesPath = path.join(AppDir, "node_modules"),
    packageJson = {
      name: `${AppNameSnake}_${uiName}`,
      private: true,
      version: "0.0.0",
      type: "module",
      scripts: {
        test: "vitest run",
        postinstall: linkNodeModulesScript(
          `../${AppNameSnake}/lib/typescript`,
          appsNodeModulesPath,
        ),
        dev: "vite",
        build: "tsc -b && vite build",
        "build:ssr": `node ../${AppNameSnake}/lib/typescript/ssr/build.ts`,
        lint: "oxlint -c ../.oxlintrc.json",
        format: 'oxfmt "**/*.{ts,tsx,js,jsx,mjs,cjs}"',
        preview: "vite preview",
      },
    };

  log(
    { level: 2, color: "BLUE" },
    `\nCreating minimal package.json for ${AppNameSnake}_${uiName}...`,
  );

  await writeFile(file, JSON.stringify(packageJson, null, 2));

  return {
    type: "file_created",
    path: file,
    content: `Minimal package.json for ${AppNameSnake}_${uiName} with only scripts and postinstall hook`,
  };
};

export { inject_ui_package_minimal_for_add_ui };
