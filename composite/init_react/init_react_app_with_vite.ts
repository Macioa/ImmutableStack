/**
 * Creates the React UI app with Vite, then sets it up.
 *
 * @module composite/init_react/init_react_app_with_vite
 * @example
 * ```ts
 * import { init_react_app_with_vite } from "@/composite/init_react/init_react_app_with_vite";
 * await init_react_app_with_vite(appData, "ui", { scaffold: true, offline: false });
 * ```
 */
import { gen_vite_supervisor } from "../../generators/init_phoenix/gen_vite_supervisor";
import { gen_app_css } from "../../generators/init_react/gen_app_css";
import { gen_index_css } from "../../generators/init_react/gen_index_css";
import { remove_vite_template_assets } from "../../generators/init_react/remove_vite_template_assets";
import { inject_main_tsx_doc } from "../../injectors/init_react/inject_main_tsx_doc";
import { inject_display_font } from "../../injectors/init_react/inject_display_font";
import { inject_theme } from "../../injectors/init_react/inject_theme";
import { gen_ssr_lib } from "../../generators/init_react/gen_ssr_lib";
import { gen_app_tsx } from "../../generators/init_react/gen_app_tsx";
import { gen_home_tsx } from "../../generators/init_react/gen_home_tsx";
import { inject_shared_index_css } from "../../injectors/init_react/inject_shared_index_css";
import { inject_vite_supervisor_to_application_ex } from "../../injectors/init_phoenix/inject_vite_supervisor_to_application_ex";
import { inject_build_aliases } from "../../injectors/init_react/inject_build_aliases";
import { inject_vite_build_output } from "../../injectors/init_react/inject_vite_build_output";
import { AppData } from "../../readers/get_app_data";
import { init_evolution } from "./init_evolution";
import { execute as exec } from "../../runners";
import { log } from "../../utils/logger";

const CREATE_VITE = "create-vite@9.3.4";

/** offline: use the pinned create-vite from the local npx cache when present */
const scaffold_react_app_with_vite = async (
  { AppNameSnake, AppDir }: AppData,
  uiName: string = "ui",
  { offline = false }: { offline?: boolean } = {},
) => {
  log(
    { level: 1, color: "BLUE" },
    `\nGenerating React App: ${AppNameSnake}_${uiName} with Vite ...`,
  );
  const npx = offline ? "npx --prefer-offline" : "npx";
  return exec(
    {
      command: `y | ${npx} ${CREATE_VITE} ${AppNameSnake}_${uiName} --template react-ts --no-install`,
      dir: AppDir,
    },
    "init_react_app_with_vite",
  );
};

/** The supervisor that runs Vite with the Phoenix server, started by the web application */
const gen_supervisor = async (appdata: AppData, uiName: string) => [
  await gen_vite_supervisor(appdata, uiName),
  await inject_vite_supervisor_to_application_ex(appdata),
];

/**
 * scaffold: false when create-vite already ran, e.g. in parallel with phx.new.
 * supervise: false for a later UI, which joins the Vite supervisor the first one made.
 */
const init_react_app_with_vite = async (
  appdata: AppData,
  uiName: string = "ui",
  {
    scaffold = true,
    offline = false,
    supervise = true,
  }: { scaffold?: boolean; offline?: boolean; supervise?: boolean } = {},
) => {
  const _init = scaffold ? await scaffold_react_app_with_vite(appdata, uiName, { offline }) : null,
    _logged = log({ level: 1, color: "BLUE" }, "\nConfiguring Vite build output and aliases..."),
    tasks = [
      await inject_build_aliases(appdata, uiName),
      await inject_vite_build_output(appdata, uiName),
      ...(supervise ? await gen_supervisor(appdata, uiName) : []),
      await gen_app_tsx(appdata, uiName),
      await gen_home_tsx(appdata),
      await gen_app_css(appdata, uiName),
      await gen_index_css(appdata, uiName),
      await remove_vite_template_assets(appdata, uiName),
      await inject_display_font(appdata, uiName),
      await inject_theme(appdata, uiName),
      await inject_main_tsx_doc(appdata, uiName),
      await inject_shared_index_css(appdata, uiName),
      await gen_ssr_lib(appdata),
      await init_evolution(appdata, uiName),
    ];

  return tasks.flat();
};

export { init_react_app_with_vite, scaffold_react_app_with_vite };
