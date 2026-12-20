/**
 * Updates the apps package.json with the scripts and dependencies a UI app needs.
 *
 * @module generators/add_ui/gen_update_apps_package_json
 * @example
 * ```ts
 * import { gen_update_apps_package_json } from "@/generators/add_ui/gen_update_apps_package_json";
 * await gen_update_apps_package_json(appData, "ui");
 * ```
 */
import path from "path";
import { readFile, writeFile } from "fs/promises";
import { AppData } from "../../readers/get_app_data";
import { log } from "../../utils/logger";
import { appsPackageJson } from "../init_react/gen_apps_package_json";

const MAIN_TSX_DISPLAY_FONT_FALLBACK_AND_RIVE_HERO_DEPS = {
  "@fontsource/cinzel": "^5.3.0",
  "@rive-app/canvas-advanced-lite": "2.26.4",
};

/** pnpm dev:<ui>, build:<ui> and test:<ui>: the scripts a UI adds to apps/package.json */
const uiScripts = (AppNameSnake: string, uiName: string): Record<string, string> => ({
  [`dev:${uiName}`]: `cd ${AppNameSnake}_${uiName} && vite`,
  [`build:${uiName}`]: `cd ${AppNameSnake}_${uiName} && tsc -b && vite build`,
  [`test:${uiName}`]: `cd ${AppNameSnake}_${uiName} && vitest run`,
});

/** An app's scripts merged into apps/package.json's: existing keys keep their place */
const withScripts = (existing: Record<string, string> = {}, scripts: Record<string, string>) => ({
  ...existing,
  ...scripts,
});

/** One command running every UI's script of a kind: dev -> pnpm run dev:ui & pnpm run dev:admin */
const runAll = (scripts: Record<string, string>, kind: string, separator: string) =>
  Object.keys(scripts)
    .filter((key) => key.startsWith(`${kind}:`))
    .map((key) => `pnpm run ${key}`)
    .join(separator);

const gen_update_apps_package_json = async (
  appdata: AppData,
  uiName: string,
  { scripts = uiScripts(appdata.AppNameSnake, uiName) }: { scripts?: Record<string, string> } = {},
) => {
  const { AppNameSnake, AppDir } = appdata,
    file = path.join(AppDir, "package.json");

  log(
    { level: 2, color: "BLUE" },
    `\nUpdating centralized apps/package.json for ${AppNameSnake}_${uiName}...`,
  );

  try {
    const existingContent = await readFile(file, "utf-8"),
      existingPackageJson = JSON.parse(existingContent),
      updatedScripts = {
        ...withScripts(existingPackageJson.scripts, scripts),
        dev: runAll(existingPackageJson.scripts, "dev", " & "),
        build: runAll(existingPackageJson.scripts, "build", " && "),
        test: runAll(existingPackageJson.scripts, "test", " && "),
      },
      updatedPackageJson = {
        ...existingPackageJson,
        scripts: updatedScripts,
        dependencies: {
          ...MAIN_TSX_DISPLAY_FONT_FALLBACK_AND_RIVE_HERO_DEPS,
          ...existingPackageJson.dependencies,
        },
      };

    await writeFile(file, JSON.stringify(updatedPackageJson, null, 2));

    return {
      type: "file_updated",
      path: file,
      content: `Updated centralized apps/package.json to include ${AppNameSnake}_${uiName} scripts`,
    };
  } catch (_error) {
    log(
      { level: 2, color: "YELLOW" },
      `\nCreating new centralized apps/package.json for ${AppNameSnake}_${uiName}...`,
    );

    const packageJson = appsPackageJson(AppNameSnake, uiName);

    await writeFile(file, JSON.stringify(packageJson, null, 2));

    return {
      type: "file_created",
      path: file,
      content: `Created centralized apps/package.json with ${AppNameSnake}_${uiName} scripts`,
    };
  }
};

export { gen_update_apps_package_json, uiScripts, withScripts };
