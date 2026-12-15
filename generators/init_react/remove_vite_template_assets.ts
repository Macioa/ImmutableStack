/**
 * Removes the create-vite demo files a new UI does not use, and moves its React logo to
 * lib/typescript/components/assets the first time, where the shared Home page imports it.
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
 * create-vite's demo files the Immutable page does not use (its favicon is the Vite logo), its styles
 * (lib/typescript/components has Home.css and index.css) and its per-app ESLint config: apps/.oxlintrc.json lints every app
 */
const TEMPLATE_ASSETS = [
  "public/favicon.svg",
  "public/icons.svg",
  "src/assets/hero.png",
  "src/assets/vite.svg",
  "src/App.css",
  "src/index.css",
  "eslint.config.js",
];

const REACT_LOGO = "src/assets/react.svg";

/** The first UI's React logo becomes the shared one; later UIs' copies are dropped */
const share_react_logo = async (UiDir: string, TypescriptDir: string) => {
  const logo = path.join(UiDir, REACT_LOGO),
    shared = path.join(TypescriptDir, "components/assets/react.svg");
  if (!fs.existsSync(logo)) return [];
  if (fs.existsSync(shared)) return fs.promises.rm(logo, { force: true }).then(() => []);
  await fs.promises.mkdir(path.dirname(shared), { recursive: true });
  await fs.promises.rename(logo, shared);
  return [{ type: "file_created", path: shared }];
};

/** create-vite's src/assets is empty once its files are removed or shared */
const remove_empty_assets_dir = async (UiDir: string) => {
  const dir = path.join(UiDir, "src/assets");
  return fs.existsSync(dir) && fs.readdirSync(dir).length === 0 ? fs.promises.rmdir(dir) : null;
};

const remove_vite_template_assets = async (
  { AppNameSnake, AppDir, TypescriptDir }: AppData,
  uiName: string = "ui",
) => {
  const UiDir = path.join(AppDir, `${AppNameSnake}_${uiName}`),
    files = TEMPLATE_ASSETS.map((file) => path.join(UiDir, file)).filter((file) =>
      fs.existsSync(file),
    ),
    _removed = await Promise.all(files.map((file) => fs.promises.rm(file, { force: true }))),
    logo = await share_react_logo(UiDir, TypescriptDir),
    _emptied = await remove_empty_assets_dir(UiDir);
  return [...files.map((file) => ({ type: "file_deleted", path: file })), ...logo];
};

export { remove_vite_template_assets };
