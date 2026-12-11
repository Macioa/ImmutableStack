/**
 * Builds the folder of a child app in the umbrella's apps/ folder: apps/<app>_<suffix>, such as a
 * UI (apps/my_app_ui) or a web app (apps/my_app_web).
 *
 * @module injectors/shared/app_dirs
 * @example
 * ```ts
 * import { ui_dir, web_dir } from "@/injectors/shared/app_dirs";
 * const UiDir = ui_dir(appData, "admin");
 * const WebDir = web_dir(appData);
 * ```
 */
import path from "path";
import { AppData } from "../../readers/get_app_data";

type AppDirData = Pick<AppData, "AppNameSnake" | "AppDir">;

const child_app_dir = ({ AppNameSnake, AppDir }: AppDirData, suffix: string) =>
  path.join(AppDir, `${AppNameSnake}_${suffix}`);

const ui_dir = (appData: AppDirData, uiName: string = "ui") => child_app_dir(appData, uiName);

const web_dir = (appData: AppDirData, webName: string = "web") => child_app_dir(appData, webName);

export { child_app_dir, ui_dir, web_dir };
