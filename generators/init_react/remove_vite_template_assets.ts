/**
 * Removes the create-vite demo files a new UI does not use.
 *
 * @module generators/init_react/remove_vite_template_assets
 * @example
 * ```ts
 * import { remove_vite_template_assets } from "@/generators/init_react/remove_vite_template_assets";
 * remove_vite_template_assets(appData, "ui");
 * ```
 */
import path from "path";
import fs from "fs";
import { AppData } from "../../readers/get_app_data";

/**
 * create-vite's demo files the Immutable page does not use (its favicon is the Vite logo), and its
 * per-app ESLint config: apps/.oxlintrc.json lints every app
 */
const TEMPLATE_ASSETS = [
  "public/favicon.svg",
  "public/icons.svg",
  "src/assets/hero.png",
  "src/assets/vite.svg",
  "eslint.config.js",
];

const remove_vite_template_assets = async (
  { AppNameSnake, AppDir }: AppData,
  uiName: string = "ui",
) => {
  const UiDir = path.join(AppDir, `${AppNameSnake}_${uiName}`),
    files = TEMPLATE_ASSETS.map((file) => path.join(UiDir, file)).filter((file) =>
      fs.existsSync(file),
    );
  await Promise.all(files.map((file) => fs.promises.rm(file, { force: true })));
  return files.map((file) => ({ type: "file_deleted", path: file }));
};

export { remove_vite_template_assets };
