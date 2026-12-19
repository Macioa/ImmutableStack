/**
 * Configures the Phoenix web app to serve the React UI.
 *
 * @module composite/init_phoenix/configure_phoenix_to_serve_react
 * @example
 * ```ts
 * import { configure_phoenix_to_serve_react } from "@/composite/init_phoenix/configure_phoenix_to_serve_react";
 * await configure_phoenix_to_serve_react(appData, "ui", "web");
 * ```
 */
import { gen_config_export } from "@/generators/init_phoenix/gen_config_export";
import { gen_custom_compiler } from "@/generators/init_phoenix/gen_custom_compiler";
import { gen_page_controller } from "@/generators/init_phoenix/gen_page_handler";
import { gen_live_layout } from "@/generators/init_phoenix/gen_live_layout";
import { gen_live_sse } from "@/generators/init_phoenix/gen_live_sse";
import { inject_live_view_to_web } from "@/injectors/init_phoenix/inject_live_view_to_web";
import { inject_custom_compile_to_mix_exs } from "@/injectors/init_phoenix/inject_custom_compile_to_mix_exs";
import { inject_theme_config } from "@/injectors/init_phoenix/inject_theme_config";
import { inject_page_to_router } from "@/injectors/init_phoenix/inject_page_to_router";
import { inject_static_output_to_endpoint } from "@/injectors/init_phoenix/inject_static_ouput_to_endpoint";
import { AppData } from "@/readers/get_app_data";
import { apiTarget } from "@/readers/genfile/gen_target";

const configure_phoenix_to_serve_react = async (
  appdata: AppData,
  uiName: string = "ui",
  webName: string = "web",
) => {
  const page_controller = await gen_page_controller(appdata, uiName, webName),
    endpoint = await inject_static_output_to_endpoint(appdata, uiName, webName),
    router = await inject_page_to_router(appdata, webName),
    live_view = await inject_live_view_to_web(appdata, webName),
    live_layout = await gen_live_layout(appdata, webName),
    live_sse = await gen_live_sse(apiTarget(appdata, webName)),
    custom_compile = await gen_custom_compiler(appdata, uiName),
    export_config = await gen_config_export(appdata),
    theme_config = await inject_theme_config(appdata),
    mix = await inject_custom_compile_to_mix_exs(appdata, webName);

  return [
    page_controller,
    endpoint,
    router,
    live_view,
    live_layout,
    live_sse,
    custom_compile,
    export_config,
    theme_config,
    mix,
  ].flat();
};

export { configure_phoenix_to_serve_react };
