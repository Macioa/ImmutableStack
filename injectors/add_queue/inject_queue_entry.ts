/**
 * Adds a queue or stream entry to the imm_queue config block, creating the block if needed.
 *
 * @module injectors/add_queue/inject_queue_entry
 * @example
 * ```ts
 * import { inject_queue_entry } from "@/injectors/add_queue/inject_queue_entry";
 * inject_queue_entry(appData, queueOpts);
 * ```
 */
import { join } from "@/utils/path";
import { inject_file, Injection, InjectType as T } from "..";
import { AppData } from "@/readers/get_app_data";
import { QueueOpts } from "@/generators/add_queue";

const MARKER = "config :imm_queue";
const LIST = "queues_and_streams: [";

const BLOCK = `
# Queues, pub-subs and logstreams: https://github.com/Macioa/imm_queue
${MARKER},
  ${LIST}]
`;

/** After the components list (imm_release_manager), so queues sit with the other components */
const withBlock = (content: string) =>
  content.includes(MARKER)
    ? content
    : content.replace(/(config :imm_release_manager,\s*components:\s*\[[^\]]*\]\n)/, `$1${BLOCK}`);

/** A queue or logstream without a worker stops startup, so it waits commented until add_worker */
const entryLine = ({ name, type }: QueueOpts) =>
  type === "pub_sub"
    ? `[id: "${name}", type: :pub_sub, workers: []],`
    : `# [id: "${name}", type: :${type}, workers: []], # needs a worker: immutable -add_worker <name> -queue ${name}`;

const withEntry = (opts: QueueOpts) => (content: string) =>
  content.includes(`id: "${opts.name}"`)
    ? content
    : content.replace(LIST, `${LIST}\n    ${entryLine(opts)}\n`);

const inject_queue_entry = ({ UmbrellaDir }: AppData, opts: QueueOpts) => {
  const injections: Injection[] = [
    [T.REPLACE, /[\s\S]*/, (content: string) => withEntry(opts)(withBlock(content))],
  ];
  return inject_file(
    { file: join(UmbrellaDir || "", "config/config.exs"), injections },
    "inject_queue_entry",
  );
};

export { inject_queue_entry };
