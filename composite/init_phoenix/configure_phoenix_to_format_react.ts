import { gen_lib_formatter } from "@/generators/init_phoenix/gen_lib_formatter";
import { inject_custom_format_to_mix_exs } from "@/injectors/init_phoenix/inject_custom_format_to_mix_exs";
import { AppData } from "@/readers/get_app_data";

const configure_phoenix_to_format_react = async (appdata: AppData, _uiName: string = "ui") => {
  const libFormatterSkipsTypescriptNodeModules = gen_lib_formatter(appdata),
    mix = inject_custom_format_to_mix_exs(appdata);

  return [libFormatterSkipsTypescriptNodeModules, mix].flat();
};

export { configure_phoenix_to_format_react };
