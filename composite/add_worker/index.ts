/**
 * Generates a worker app; without a queue option the worker gets a queue of its own, named after it.
 *
 * @module composite/add_worker/index
 * @example
 * ```ts
 * import { add_worker } from "@/composite/add_worker";
 * await add_worker(appData, { name: "mailer", queue: "jobs" });
 * ```
 */
import { baseName, findQueueType } from "@/generators/add_queue";
import { gen_worker, workerApp, workerComponent, workerModule } from "@/generators/add_worker";
import { inject_lib_app_to_umbrella } from "@/injectors/add_queue";
import { inject_worker_to_queue } from "@/injectors/add_worker";
import { inject_component_to_config } from "@/injectors/release";
import { sync_docker } from "@/composite/init_docker";
import { AppData } from "@/readers/get_app_data";
import { log } from "@/utils/logger";
import { add_queue } from "../add_queue";

/** Without -queue the worker gets a queue of its own, named after it */
const ensureQueue = async (appData: AppData, { name, queue }: { name: string; queue?: string }) => {
  if (!queue)
    return { queue: baseName(name), created: await add_queue(appData, { name, type: "queue" }) };
  if (!findQueueType(appData, baseName(queue)))
    throw new Error(`No queue "${queue}": create it with immutable -add_queue ${queue}`);
  return { queue: baseName(queue), created: [] };
};

const add_worker = async (
  appData: AppData,
  { name: given, queue: queueOpt }: { name: string; queue?: string },
) => {
  const name = baseName(given),
    { queue, created } = await ensureQueue(appData, { name, queue: queueOpt }),
    app = workerApp(appData, name),
    _logged = log({ level: 2, color: "BLUE" }, `\nGenerating worker: ${app} for queue ${queue}...`),
    generated = await gen_worker(appData, { name, queue }),
    umbrella = await inject_lib_app_to_umbrella(appData, { app }),
    componentConfigBeforeQueueEntryWritesConfigExs = await inject_component_to_config(appData, {
      name: workerComponent(name),
      app,
    }),
    entry = await inject_worker_to_queue(appData, {
      queue,
      module: workerModule(appData, name),
    }),
    docker = await sync_docker(appData);

  return [
    created,
    generated,
    umbrella,
    componentConfigBeforeQueueEntryWritesConfigExs,
    entry,
    docker,
  ].flat(2);
};

export { add_worker };
