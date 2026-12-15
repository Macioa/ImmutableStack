/**
 * Adds a queue or stream entry to the imm_queue config block, creating the block if needed.
 * The block points Oban at the main repo, not whichever repo is listed first (e.g. a billing db).
 *
 * @module injectors/add_queue/inject_queue_entry
 * @example
 * ```ts
 * import { inject_queue_entry } from "@/injectors/add_queue/inject_queue_entry";
 * inject_queue_entry(appData, queueOpts);
 * ```
 */
import { join } from "@/utils/path";
import { closingBracket } from "@/utils/brackets";
import { inject_file, Injection, InjectType as T } from "..";
import { AppData } from "@/readers/get_app_data";
import { QueueOpts } from "@/generators/add_queue";

const MARKER = "config :imm_queue";
const LIST = "queues_and_streams: [";

const blockWithObanOnMainRepo = (AppNameCamel: string) => `
# Queues, pub-subs and logstreams: https://github.com/Macioa/imm_queue
${MARKER},
  oban: [repo: ${AppNameCamel}.Repo],
  ${LIST}]
`;

/** The end of the components list, which holds lists of its own (db: {:my_db, db: []}) */
const endOfComponents = (content: string) => {
  const list = content.match(/config :imm_release_manager,\s*components:\s*\[/);
  return list ? closingBracket(content, list.index! + list[0].length - 1) + 1 : 0;
};

/** After the components list (imm_release_manager), so queues sit with the other components */
const withBlock = (AppNameCamel: string) => (content: string) => {
  const end = endOfComponents(content);
  if (content.includes(MARKER)) return content;
  if (!end)
    throw new Error(
      "No imm_release_manager components list in config/config.exs to add queues after",
    );
  return `${content.slice(0, end)}\n${blockWithObanOnMainRepo(AppNameCamel)}${content.slice(end).replace(/^\n/, "")}`;
};

/** A queue or logstream without a worker stops startup, so it waits commented until add_worker */
const entryLine = ({ name, type }: QueueOpts) =>
  type === "pub_sub"
    ? `[id: "${name}", type: :pub_sub, workers: []],`
    : `# [id: "${name}", type: :${type}, workers: []], # needs a worker: immutable -add_worker <name> -queue ${name}`;

const withEntry = (opts: QueueOpts) => (content: string) =>
  content.includes(`id: "${opts.name}"`)
    ? content
    : content.replace(LIST, `${LIST}\n    ${entryLine(opts)}\n`);

const inject_queue_entry = ({ UmbrellaDir, AppNameCamel }: AppData, opts: QueueOpts) => {
  const injections: Injection[] = [
    [T.REPLACE, /[\s\S]*/, (content: string) => withEntry(opts)(withBlock(AppNameCamel)(content))],
  ];
  return inject_file(
    { file: join(UmbrellaDir || "", "config/config.exs"), injections },
    "inject_queue_entry",
  );
};

export { inject_queue_entry };
