/**
 * No-op kept for callers: dependencies are now managed centrally in apps/package.json.
 *
 * @module injectors/init_react/inject_react_deps
 * @example
 * ```ts
 * import { inject_react_deps } from "@/injectors/init_react/inject_react_deps";
 * await inject_react_deps(appData, "ui");
 * ```
 */
import { AppData } from "../../readers/get_app_data";

const inject_react_deps = async (_appdata: AppData, _uiName: string = "ui") => {
  return {
    type: "no_op",
    message: "Dependencies are now managed centrally in apps/package.json",
  };
};

export { inject_react_deps };
