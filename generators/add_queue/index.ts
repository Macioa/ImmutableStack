/**
 * Generates a queue component app (queue, pub_sub or logstream) with its Elixir module and helpers that name it.
 *
 * @module generators/add_queue/index
 * @example
 * ```ts
 * import { gen_queue } from "@/generators/add_queue/index";
 * gen_queue(appData, { name: "orders", type: "queue" });
 * ```
 */
import { existsSync } from "fs";
import { join } from "@/utils/path";
import { toUpperCamel } from "@/utils/string";
import { generateFile } from "..";
import { AppData } from "@/readers/get_app_data";
import { gen_lib_app } from "./gen_lib_app";

type QueueType = "queue" | "pub_sub" | "logstream";
type QueueOpts = { name: string; type: QueueType };

const SUFFIXES: Record<QueueType, string> = {
  queue: "queue",
  pub_sub: "pubsub",
  logstream: "logstream",
};

// "emails_queue" and "emails" both name the emails queue: the suffix is added, never doubled
const baseName = (name: string) => name.replace(/_(queue|pubsub|logstream|worker)$/, "");

// emails (queue) -> qwork_emails_queue, component emails_queue; user_created (pub_sub) -> ..._user_created_pubsub
const queueComponent = ({ name, type }: QueueOpts) => `${baseName(name)}_${SUFFIXES[type]}`;
const queueApp = (appData: AppData, opts: QueueOpts) =>
  `${appData.AppNameSnake}_${queueComponent(opts)}`;
const queueModule = (appData: AppData, opts: QueueOpts) => toUpperCamel(queueApp(appData, opts));

// The type of an existing queue, from its app's folder
const findQueueType = (appData: AppData, name: string) =>
  (Object.keys(SUFFIXES) as QueueType[]).find((type) =>
    existsSync(join(appData.AppDir || "", queueApp(appData, { name, type }))),
  );

const queueEx = (module: string, { name, type }: QueueOpts) => `defmodule ${module} do
  @moduledoc """
  The "${name}" ${type}. Its entry is in \`config :imm_queue, queues_and_streams\` (config/config.exs).
  Add a worker with \`immutable -add_worker <name> -queue ${name}\`.

  ## Examples

      ${module}.send(%{to: "user@example.com"})
      ${module}.send(%{to: "user@example.com"}, %{partition_key: "user_1"})
  """

  @id "${name}"

  @doc "The queue's id."
  def id, do: @id

  # message: %{headers: ..., partition_key: ..., delay_until: ...}
  @doc "Sends payload on this queue, with any extra message fields."
  def send(payload, message \\\\ %{}), do: ImmQueue.send(@id, Map.put(message, :payload, payload))
end
`;

const gen_queue = (appData: AppData, opts: QueueOpts) => {
  const app = queueApp(appData, opts),
    content = queueEx(queueModule(appData, opts), { ...opts, name: baseName(opts.name) });
  return Promise.all([
    gen_lib_app(appData, { app, deps: [appData.AppNameSnake], caller: "gen_queue" }),
    generateFile(
      { filename: `${app}.ex`, dir: join(appData.AppDir || "", app, "lib"), content },
      "gen_queue",
    ),
  ]);
};

export { gen_queue, baseName, queueApp, queueComponent, queueModule, findQueueType };
export { gen_lib_app } from "./gen_lib_app";
export type { QueueOpts, QueueType };
