/**
 * Reads where each queue's workers run: the queue entries of config :imm_queue in config/config.exs
 * and the env's `config :imm_queue, process_on: [<queue_id>: :lambda | :cloud_run | :container_app]`
 * in config/<env>/config.exs. A queue that is not listed runs on :server.
 *
 * @module readers/get_process_on
 * @example
 * ```ts
 * import { get_function_queues } from "@/readers/get_process_on";
 * const offServer = get_function_queues(appData, "prod", components);
 * ```
 */
import { join } from "@/utils/path";
import { closingBracket } from "@/utils/brackets";
import { releaseConfigFile } from "@/utils/config_paths";
import { commaList } from "@/utils/comma_list";
import { readIfExists } from "@/utils/read_file";
import { toUpperCamel } from "@/utils/string";
import { AppData } from "@/readers/get_app_data";
import type { Component } from "@/readers/get_components";
import { queueComponent, type QueueType } from "@/generators/add_queue";

type ProcessOn = "server" | "lambda" | "cloud_run" | "container_app";
type FunctionProcessOn = Exclude<ProcessOn, "server">;

type QueueEntry = {
  id: string;
  type: QueueType;
  handler: string;
  maxConcurrency: number;
  /** messages of one key run one after another */
  ordered: boolean;
  /** worker modules, as listed in workers: [...] */
  workerModules: string[];
};

type FunctionQueue = QueueEntry & {
  processOn: FunctionProcessOn;
  /** the component holding the queue's app, when the project declares one */
  queue?: Component;
  /** the components whose module works the queue */
  workerComponents: Component[];
};

const DEFAULT_MAX_CONCURRENCY = 10;
const FUNCTION_PROCESS_ON: FunctionProcessOn[] = ["lambda", "cloud_run", "container_app"];

/** The start of a `[id: "orders", ...]` queue entry, which may span lines */
const ENTRY = /\[\s*id:\s*"([^"]+)"/g;
/** The list the entries are in, so no other config's `[id: ...]` is taken for a queue */
const ENTRIES = /queues_and_streams:\s*\[/g;
/** process_on: [orders: :lambda, "reports": :cloud_run] in a config :imm_queue call */
const PROCESS_ON = /config\s+:imm_queue,[^\[]*?process_on:\s*\[([^\]]*)\]/g;
const PAIR = /"?(\w+)"?:\s*:(\w+)/g;

const configExs = ({ UmbrellaDir }: AppData) =>
  readIfExists(join(UmbrellaDir, "config", "config.exs"));

/** Commented lines are not config */
const uncommented = (config: string) =>
  config
    .split("\n")
    .filter((line) => !line.trim().startsWith("#"))
    .join("\n");

const attr = (rest: string, pattern: RegExp) => rest.match(pattern)?.[1];

const queueLists = (config: string) =>
  [...config.matchAll(ENTRIES)].map(({ 0: head, index }) =>
    config.slice(index + head.length, closingBracket(config, index + head.length - 1)),
  );

/** Each entry's id, and its text up to the closing bracket */
const entries = (list: string) =>
  [...list.matchAll(ENTRY)].map(({ 1: id, index }) => ({
    id,
    rest: list.slice(index, closingBracket(list, index) + 1),
  }));

const toEntry = ({ id, rest }: { id: string; rest: string }): QueueEntry => ({
  id,
  type: (attr(rest, /type:\s*:(\w+)/) || "queue") as QueueType,
  handler: attr(rest, /handler:\s*:(\w+)/) || "",
  maxConcurrency: Number(attr(rest, /max_concurrency:\s*(\d+)/) || DEFAULT_MAX_CONCURRENCY),
  ordered: /ordering:\s*:(partitioned|global)_fifo/.test(rest),
  workerModules: commaList(attr(rest, /workers:\s*\[([^\]]*)\]/)),
});

/** Every live queue entry in config/config.exs */
const get_queue_entries = (appData: AppData): QueueEntry[] =>
  queueLists(uncommented(configExs(appData)))
    .flatMap(entries)
    .map(toEntry);

/** config.exs, then the env's file, as Elixir loads them */
const envConfig = (appData: AppData, env: string) =>
  uncommented(
    `${configExs(appData)}\n${readIfExists(releaseConfigFile(appData.UmbrellaDir, env))}`,
  );

/** queue id => where its workers run, from config/<env>/config.exs; later lines win, as config merges */
const get_process_on = (appData: AppData, env: string): Record<string, ProcessOn> =>
  Object.fromEntries(
    [...envConfig(appData, env).matchAll(PROCESS_ON)].flatMap(([, list]) =>
      [...list.matchAll(PAIR)].map(([, id, on]) => [id, on as ProcessOn]),
    ),
  );

const queueOf = (components: Component[], { id, type }: QueueEntry) => {
  const name = queueComponent({ name: id, type });
  return components.find((c) => c.name === name);
};

const workersOf = (components: Component[], { workerModules }: QueueEntry) =>
  components.filter(({ app }) => workerModules.includes(toUpperCamel(app)));

/** The queues whose workers run off the server in env, with their queue and worker components */
const get_function_queues = (
  appData: AppData,
  env: string,
  components: Component[],
): FunctionQueue[] => {
  const processOn = get_process_on(appData, env);
  return get_queue_entries(appData)
    .filter(({ id }) => FUNCTION_PROCESS_ON.includes(processOn[id] as FunctionProcessOn))
    .map((entry) => ({
      ...entry,
      processOn: processOn[entry.id] as FunctionProcessOn,
      queue: queueOf(components, entry),
      workerComponents: workersOf(components, entry),
    }));
};

export {
  get_queue_entries,
  get_process_on,
  get_function_queues,
  DEFAULT_MAX_CONCURRENCY,
  FUNCTION_PROCESS_ON,
};
export type { ProcessOn, FunctionProcessOn, QueueEntry, FunctionQueue };
