/**
 * Adds the static plug that serves a UI's build output to the web endpoint.
 *
 * @module injectors/add_ui/inject_ui_static_serving
 * @example
 * ```ts
 * import { inject_ui_static_serving } from "@/injectors/add_ui/inject_ui_static_serving";
 * inject_ui_static_serving(appData, "admin");
 * ```
 */
import path from "path";
import { inject_file, Injection } from "../index";
import { uiStaticPlug } from "../init_phoenix/inject_static_ouput_to_endpoint";
import { AppData } from "../../readers/get_app_data";
import { log } from "../../utils/logger";

const inject_ui_static_serving = async (appdata: AppData, uiName: string) => {
  const { AppNameSnake, AppDir } = appdata,
    file = path.join(AppDir, `${AppNameSnake}_web/lib/${AppNameSnake}_web/endpoint.ex`),
    injections: Injection[] = [uiStaticPlug(AppNameSnake, uiName)],
    formatFirstSoPlugStaticHasFormatterParens = true;

  log(
    { level: 2, color: "BLUE" },
    `\nAdding ${AppNameSnake}_${uiName} static serving to endpoint...`,
  );

  return inject_file(
    { file, injections, formatFirst: formatFirstSoPlugStaticHasFormatterParens },
    "inject_ui_static_serving",
  );
};

export { inject_ui_static_serving };
