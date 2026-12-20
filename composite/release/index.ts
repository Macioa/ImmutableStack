/**
 * Sets up components and their releases (imm_release_manager) and packages through imm_dep_manager.
 *
 * @module composite/release/index
 * @example
 * ```ts
 * import { init_release } from "@/composite/release";
 * await init_release(appData);
 * ```
 */
import {
  inject_components_config,
  inject_packages_to_dep_manager,
  inject_release_manager_to_mix,
  inject_release_runtime_config,
} from "@/injectors/release";
import { AppData } from "@/readers/get_app_data";

const letReleasesWithoutRepoOrEndpointBootWithoutTheirSettings = (appData: AppData) =>
  inject_release_runtime_config(appData);

/**
 * Components and their releases (imm_release_manager); packages through imm_dep_manager,
 * so a component's release build compiles only the packages its code reaches
 */
const init_release = async (appData: AppData) => [
  await inject_release_manager_to_mix(appData),
  await inject_components_config(appData),
  await inject_packages_to_dep_manager(appData),
  await letReleasesWithoutRepoOrEndpointBootWithoutTheirSettings(appData),
];

export { init_release };
