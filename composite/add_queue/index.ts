/**
 * Generates a queue app of the given type and adds it to the umbrella.
 *
 * @module composite/add_queue/index
 * @example
 * ```ts
 * import { add_queue } from "@/composite/add_queue";
 * await add_queue(appData, { name: "jobs", type });
 * ```
 */
import { gen_queue, baseName, queueApp, queueComponent, QueueOpts } from "@/generators/add_queue";
import {
  inject_queue_to_core,
  inject_queue_names,
  inject_queue_entry,
  inject_lib_app_to_umbrella,
  inject_queue_gitignore,
} from "@/injectors/add_queue";
import { inject_component_to_config } from "@/injectors/release";
import { sync_docker } from "@/composite/init_docker";
import { AppData } from "@/readers/get_app_data";
import { log } from "@/utils/logger";

/**
 * A queue, pub-sub or logstream (imm_queue) as its own component: on the server by default,
 * or released alone or with its workers (imm_release_manager)
 */
const add_queue = async (appData: AppData, { name: given, type }: QueueOpts) => {
  const opts = { name: baseName(given), type },
    app = queueApp(appData, opts),
    _logged = log({ level: 2, color: "BLUE" }, `\nGenerating ${type}: ${app}...`),
    generated = await gen_queue(appData, opts),
    core = await inject_queue_to_core(appData),
    names = await inject_queue_names(appData),
    umbrella = await inject_lib_app_to_umbrella(appData, { app }),
    gitignore = await inject_queue_gitignore(appData),
    componentConfigAfterCoreWritesConfigExs = await inject_component_to_config(appData, {
      name: queueComponent(opts),
      app,
    }),
    entry = await inject_queue_entry(appData, opts),
    docker = await sync_docker(appData);

  return [
    generated,
    core,
    names,
    umbrella,
    gitignore,
    componentConfigAfterCoreWritesConfigExs,
    entry,
    docker,
  ].flat(2);
};

export { add_queue };
