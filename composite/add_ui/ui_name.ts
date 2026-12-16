/**
 * The UI naming rule shared by add_ui and add_auth: every UI's name ends in _ui.
 *
 * @module composite/add_ui/ui_name
 * @example
 * ```ts
 * import { toUiName } from "@/composite/add_ui/ui_name";
 * toUiName("Admin Panel"); // "admin_panel_ui"
 * ```
 */
import { toCleanSnake } from "@/utils/string";

/** Every UI's name ends in _ui: add_ui admin creates <app>_admin_ui (component admin_ui) */
const toUiName = (arg: string) => {
  const cleanName = toCleanSnake(arg);
  return cleanName.endsWith("_ui") ? cleanName : `${cleanName}_ui`;
};

export { toUiName };
