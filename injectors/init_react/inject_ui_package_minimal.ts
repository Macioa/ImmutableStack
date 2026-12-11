/**
 * Writes a minimal package.json for a UI with only its scripts and a postinstall hook that links the shared TypeScript to node_modules.
 *
 * @module injectors/init_react/inject_ui_package_minimal
 * @example
 * ```ts
 * import { inject_ui_package_minimal } from "@/injectors/init_react/inject_ui_package_minimal";
 * await inject_ui_package_minimal(appData, "ui");
 * ```
 */
import path from "path";
import { writeFile } from "fs/promises";
import { AppData } from "../../readers/get_app_data";
import { ui_dir } from "../shared/app_dirs";
import { log } from "../../utils/logger";
import { linkNodeModulesScript } from "../../utils/os_adapter";

const inject_ui_package_minimal = async (appdata: AppData, uiName: string = "ui") => {
  const { AppNameSnake, AppDir } = appdata,
    UiDir = ui_dir({ AppNameSnake, AppDir }, uiName),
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

export { inject_ui_package_minimal };
