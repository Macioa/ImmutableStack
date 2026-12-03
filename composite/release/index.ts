import { inject_components_config, inject_packages_to_dep_manager, inject_release_manager_to_mix } from "@/injectors/release";
import { AppData } from "@/readers/get_app_data";

// Components and their releases (imm_release_manager); packages through imm_dep_manager,
// so a component's release build compiles only the packages its code reaches
const init_release = async (appData: AppData) => [
  await inject_release_manager_to_mix(appData),
  await inject_components_config(appData),
  await inject_packages_to_dep_manager(appData),
];

export { init_release };
