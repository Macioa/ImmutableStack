import {
  inject_components_config,
  inject_queue_to_core,
  inject_release_manager_to_mix,
  inject_release_runtime_config,
} from "@/injectors/init_release";
import { AppData } from "@/readers/get_app_data";

// Components and their releases (imm_release_manager), and queues (imm_queue, imm_dep_manager)
const init_release = async (appData: AppData) => [
  await inject_release_manager_to_mix(appData),
  await inject_components_config(appData),
  await inject_queue_to_core(appData),
  await inject_release_runtime_config(appData),
];

export { init_release };
