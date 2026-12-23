/**
 * Creates the React app for a UI added with add_ui.
 *
 * @module composite/add_ui/init_react_app_for_add_ui
 * @example
 * ```ts
 * import { init_react_app_for_add_ui } from "@/composite/add_ui/init_react_app_for_add_ui";
 * await init_react_app_for_add_ui(appData, "admin", { offline: false });
 * ```
 */
import { AppData } from "../../readers/get_app_data";
import { init_react_app_with_vite } from "../init_react/init_react_app_with_vite";

/** offline: create-vite from the local npx cache, for projects using the dep cache */
const init_react_app_for_add_ui = async (
  appdata: AppData,
  uiName: string = "ui",
  { offline = false }: { offline?: boolean } = {},
) => init_react_app_with_vite(appdata, uiName, { offline, supervise: false });

export { init_react_app_for_add_ui };
