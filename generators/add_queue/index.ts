import { join } from "@/utils/path";
import { toUpperCamel } from "@/utils/string";
import { generateFile } from "..";
import { AppData } from "@/readers/get_app_data";
import { gen_lib_app } from "./gen_lib_app";

type QueueType = "queue" | "pub_sub" | "logstream";
type QueueOpts = { name: string; type: QueueType };

// emails -> qwork_emails_queue, component emails_queue
const queueApp = ({ AppNameSnake }: AppData, name: string) => `${AppNameSnake}_${name}_queue`;
const queueModule = (appData: AppData, name: string) => toUpperCamel(queueApp(appData, name));

const queueEx = (module: string, { name, type }: QueueOpts) => `defmodule ${module} do
  @moduledoc """
  The "${name}" ${type}. Its entry is in \`config :imm_queue, queues_and_streams\` (config/config.exs).
  Add a worker with \`immutable -add_worker <name> -queue ${name}\`.
  """

  @id "${name}"

  def id, do: @id

  # message: %{headers: ..., partition_key: ..., delay_until: ...}
  def send(payload, message \\\\ %{}), do: ImmQueue.send(@id, Map.put(message, :payload, payload))
end
`;

const gen_queue = (appData: AppData, opts: QueueOpts) => {
  const app = queueApp(appData, opts.name);
  return Promise.all([
    gen_lib_app(appData, { app, deps: [appData.AppNameSnake], caller: "gen_queue" }),
    generateFile(
      { filename: `${app}.ex`, dir: join(appData.AppDir || "", app, "lib"), content: queueEx(queueModule(appData, opts.name), opts) },
      "gen_queue"
    ),
  ]);
};

export { gen_queue, queueApp, queueModule };
export { gen_lib_app } from "./gen_lib_app";
export type { QueueOpts, QueueType };
