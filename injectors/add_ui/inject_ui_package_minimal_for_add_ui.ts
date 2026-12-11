/**
 * Writes a minimal package.json for a new UI added with add_ui (the same file init writes for its UI).
 *
 * @module injectors/add_ui/inject_ui_package_minimal_for_add_ui
 * @example
 * ```ts
 * import { inject_ui_package_minimal_for_add_ui } from "@/injectors/add_ui/inject_ui_package_minimal_for_add_ui";
 * await inject_ui_package_minimal_for_add_ui(appData, "admin");
 * ```
 */
import { AppData } from "../../readers/get_app_data";
import { inject_ui_package_minimal } from "../init_react/inject_ui_package_minimal";

const inject_ui_package_minimal_for_add_ui = (appdata: AppData, uiName: string) =>
  inject_ui_package_minimal(appdata, uiName);

export { inject_ui_package_minimal_for_add_ui };
