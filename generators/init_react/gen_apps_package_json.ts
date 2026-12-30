/**
 * Writes the package.json shared by every app under apps/.
 *
 * appsPackageJson is its content when it holds one UI.
 *
 * @module generators/init_react/gen_apps_package_json
 * @example
 * ```ts
 * import { gen_apps_package_json } from "@/generators/init_react/gen_apps_package_json";
 * gen_apps_package_json(appData);
 * ```
 */
import path from "path";
import { writeFile } from "fs/promises";
import { AppData } from "../../readers/get_app_data";
import { log } from "../../utils/logger";
import { immPackage } from "@/utils/imm_libs";

const appsPackageJson = (AppNameSnake: string, uiName: string) => ({
  name: `${AppNameSnake}_ui_apps`,
  version: "1.0.0",
  private: true,
  scripts: {
    [`dev:${uiName}`]: `cd ${AppNameSnake}_${uiName} && vite`,
    dev: `pnpm run dev:${uiName}`,
    [`build:${uiName}`]: `cd ${AppNameSnake}_${uiName} && tsc -b && vite build`,
    build: `pnpm run build:${uiName}`,
    [`test:${uiName}`]: `cd ${AppNameSnake}_${uiName} && vitest run`,
    test: `pnpm run test:${uiName}`,
  },
  dependencies: {
    "@fontsource/cinzel": "^5.3.0",
    "@reduxjs/toolkit": "^2.15.0",
    "@rive-app/canvas-advanced-lite": "2.26.4",
    "@types/react-redux": "^7.1.35",
    deepmerge: "^4.3.1",
    imm_asset_stream_ts: immPackage("imm_asset_stream_ts"),
    "react-redux": "^9.3.1",
    mincurrypipe: "^3.0.3",
    phoenix: "^1.8.17",
    react: "^19.3.1",
    "react-dom": "^19.3.1",
  },
  devDependencies: {
    "@originjs/vite-plugin-federation": "^1.4.1",
    "@types/node": "^24.10.0",
    "lorem-ipsum": "^3.0.0",
    "@types/phoenix": "^1.6.8",
    "@testing-library/dom": "^10.4.2",
    "@testing-library/jest-dom": "^8.0.0",
    "@testing-library/react": "^16.3.3",
    "@testing-library/user-event": "^14.6.13",
    "@types/react": "^19.3.3",
    "@types/react-dom": "^19.3.0",
    "@vitejs/plugin-react": "^6.3.0",
    jsdom: "^31.0.1",
    oxlint: "^1.95.0",
    typedoc: "0.28.20",
    "typedoc-plugin-missing-exports": "^4.1.4",
    typescript: "~7.0.2",
    vitest: "^5.1.2",
    vite: "^8.3.8",
  },
});

const gen_apps_package_json = async (appdata: AppData) => {
  const { AppNameSnake, AppDir } = appdata,
    file = path.join(AppDir, "package.json"),
    base = appsPackageJson(AppNameSnake, "ui"),
    packageJson = {
      ...base,
      devDependencies: { ...base.devDependencies, oxfmt: "^0.80.0" },
    };

  log({ level: 2, color: "BLUE" }, `\nGenerating centralized apps/package.json...`);

  await writeFile(file, JSON.stringify(packageJson, null, 2));

  return {
    type: "file_created",
    path: file,
    content: "Centralized apps/package.json with all UI dependencies and orchestration scripts",
  };
};

export { gen_apps_package_json, appsPackageJson };
