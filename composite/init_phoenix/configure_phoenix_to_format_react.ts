/**
 * Configures the Phoenix formatter to format the React code, skipping TypeScript node_modules,
 * and mix lint / mix docs with their credo setup.
 *
 * @module composite/init_phoenix/configure_phoenix_to_format_react
 * @example
 * ```ts
 * import { configure_phoenix_to_format_react } from "@/composite/init_phoenix/configure_phoenix_to_format_react";
 * await configure_phoenix_to_format_react(appData, "ui");
 * ```
 */
import { gen_credo_config } from "@/generators/init_phoenix/gen_credo_config";
import { gen_lib_formatter } from "@/generators/init_phoenix/gen_lib_formatter";
import { inject_custom_format_to_mix_exs } from "@/injectors/init_phoenix/inject_custom_format_to_mix_exs";
import { AppData } from "@/readers/get_app_data";

const configure_phoenix_to_format_react = async (appdata: AppData, _uiName: string = "ui") => {
  const libFormatterSkipsTypescriptNodeModules = gen_lib_formatter(appdata),
    mix = inject_custom_format_to_mix_exs(appdata),
    credo = gen_credo_config(appdata);

  return [libFormatterSkipsTypescriptNodeModules, mix, credo].flat();
};

export { configure_phoenix_to_format_react };
