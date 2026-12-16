/**
 * No-op kept for callers: package scripts are now managed centrally in apps/package.json.
 *
 * @module injectors/init_react/inject_package_scripts
 * @example
 * ```ts
 * import { inject_package_scripts } from "@/injectors/init_react/inject_package_scripts";
 * await inject_package_scripts(appData, "ui");
 * ```
 */
import { AppData } from "../../readers/get_app_data";

const inject_package_scripts = async (_appdata: AppData, _uiName: string = "ui") => {
  return {
    type: "no_op",
    message: "Package scripts are now managed centrally in apps/package.json",
  };
};

export { inject_package_scripts };
