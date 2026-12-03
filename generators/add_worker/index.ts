import { join } from "@/utils/path";
import { toUpperCamel } from "@/utils/string";
import { generateFile } from "..";
import { AppData } from "@/readers/get_app_data";
import { gen_lib_app, queueApp, queueModule } from "../add_queue";

type WorkerOpts = { name: string; queue: string };

// send_email -> qwork_send_email_worker, component send_email_worker
const workerApp = ({ AppNameSnake }: AppData, name: string) => `${AppNameSnake}_${name}_worker`;
const workerModule = (appData: AppData, name: string) => toUpperCamel(workerApp(appData, name));

const workerEx = (module: string, queue: string, queueId: string) => `defmodule ${module} do
  @moduledoc """
  Runs each message of the "${queueId}" queue (config :imm_queue, config/config.exs).
  Return \`:ok\` or \`{:ok, _}\` on success; \`{:error, _}\`, a raise or an exit fails the message.
  """
  @behaviour ImmQueue.Worker

  require Logger

  # Its queue: a release of this worker alone keeps the queue that feeds it
  def queue, do: ${queue}

  @impl true
  def perform(%ImmQueue.Message{payload: payload}) do
    Logger.info("${module}: #{inspect(payload)}")
    :ok
  end
end
`;

const workerTest = (module: string, queue: string) => `defmodule ${module}Test do
  use ExUnit.Case, async: true

  test "runs a message" do
    assert :ok = ${module}.perform(%ImmQueue.Message{payload: %{"key" => "value"}})
  end

  test "names its queue" do
    assert ${module}.queue() == ${queue}
  end
end
`;

const gen_worker = (appData: AppData, { name, queue }: WorkerOpts) => {
  const app = workerApp(appData, name);
  const module = workerModule(appData, name);
  const dir = join(appData.AppDir || "", app);
  return Promise.all([
    gen_lib_app(appData, { app, deps: [appData.AppNameSnake, queueApp(appData, queue)], caller: "gen_worker" }),
    generateFile({ filename: `${app}.ex`, dir: join(dir, "lib"), content: workerEx(module, queueModule(appData, queue), queue) }, "gen_worker"),
    generateFile({ filename: `${app}_test.exs`, dir: join(dir, "test"), content: workerTest(module, queueModule(appData, queue)) }, "gen_worker"),
  ]);
};

export { gen_worker, workerApp, workerModule };
export type { WorkerOpts };
