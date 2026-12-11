/**
 * Wires a worker module into its queue's config entry, making a commented entry left by add_queue live.
 *
 * @module injectors/add_worker/index
 * @example
 * ```ts
 * import { inject_worker_to_queue } from "@/injectors/add_worker";
 * inject_worker_to_queue(appData, { queue: "emails", module: "MyApp.EmailWorker" });
 * ```
 */
import { join } from "@/utils/path";
import { inject_file, Injection, InjectType as T } from "..";
import { AppData } from "@/readers/get_app_data";

/** The commented entry add_queue left (a queue waits for its first worker) goes live */
const uncomment = (queue: string) => (content: string) =>
  content.replace(new RegExp(`# (\\[id: "${queue}",[^\\n]*?\\]),? # needs a worker[^\\n]*`), "$1,");

/** `workers: [A]` in the queue's entry becomes `workers: [A, B]` */
const withWorker = (queue: string, module: string) => (content: string) =>
  content.replace(
    new RegExp(`(\\[id:\\s*"${queue}",[^\\[]*?workers:\\s*\\[)([^\\]]*)\\]`),
    (match, head, workers) =>
      workers.includes(module)
        ? match
        : `${head}${[workers.trim(), module].filter(Boolean).join(", ")}]`,
  );

const inject_worker_to_queue = (
  { UmbrellaDir }: AppData,
  { queue, module }: { queue: string; module: string },
) => {
  const injections: Injection[] = [
    [
      T.REPLACE,
      /[\s\S]*/,
      (content: string) => withWorker(queue, module)(uncomment(queue)(content)),
    ],
  ];
  return inject_file(
    { file: join(UmbrellaDir || "", "config/config.exs"), injections },
    "inject_worker_to_queue",
  );
};

export { inject_worker_to_queue };
