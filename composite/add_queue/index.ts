import { gen_queue, baseName, queueApp, queueComponent, QueueOpts } from "@/generators/add_queue";
import { inject_queue_to_core, inject_queue_entry, inject_lib_app_to_umbrella, inject_queue_gitignore } from "@/injectors/add_queue";
import { inject_component_to_config } from "@/injectors/init_release";
import { AppData } from "@/readers/get_app_data";
import { log } from "@/utils/logger";

// A queue, pub-sub or logstream (imm_queue) as its own component: on the server by default,
// or released alone or with its workers (imm_release_manager)
const add_queue = async (appData: AppData, { name: given, type }: QueueOpts) => {
  const opts = { name: baseName(given), type };
  const app = queueApp(appData, opts);
  log({ level: 2, color: "BLUE" }, `\nGenerating ${type}: ${app}...`);

  const generated = await gen_queue(appData, opts);
  const core = await inject_queue_to_core(appData);
  const umbrella = await inject_lib_app_to_umbrella(appData, { app });
  const gitignore = await inject_queue_gitignore(appData);
  // Both write config.exs: one after the other
  const component = await inject_component_to_config(appData, { name: queueComponent(opts), app });
  const entry = await inject_queue_entry(appData, opts);

  return [generated, core, umbrella, gitignore, component, entry].flat(2);
};

export { add_queue };
