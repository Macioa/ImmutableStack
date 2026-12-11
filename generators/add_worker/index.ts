/**
 * Generates a worker component app that consumes a queue, with its Elixir module and test.
 *
 * @module generators/add_worker/index
 * @example
 * ```ts
 * import { gen_worker } from "@/generators/add_worker/index";
 * gen_worker(appData, { name: "mailer", queue: "orders" });
 * ```
 */
import { join } from "@/utils/path";
import { toUpperCamel } from "@/utils/string";
import { generateFile } from "..";
import { AppData } from "@/readers/get_app_data";
import { gen_lib_app, baseName } from "../add_queue";

type WorkerOpts = { name: string; queue: string };

/** send_email or send_email_worker -> qwork_send_email_worker, component send_email_worker */
const workerComponent = (name: string) => `${baseName(name)}_worker`;
const workerApp = ({ AppNameSnake }: AppData, name: string) =>
  `${AppNameSnake}_${workerComponent(name)}`;
const workerModule = (appData: AppData, name: string) => toUpperCamel(workerApp(appData, name));

/**
 * The worker names its queue by id, never the queue's app: released alone it holds ImmQueue and
 * the shared code it uses, none of the queue app's code
 */
const workerEx = (module: string, queue: string) => `defmodule ${module} do
  @moduledoc """
  Runs each message of the "${queue}" queue (config :imm_queue, config/config.exs).
  Return \`:ok\` or \`{:ok, _}\` on success; \`{:error, _}\`, a raise or an exit fails the message.

  ## Examples

      ${module}.perform(%ImmQueue.Message{payload: %{"key" => "value"}})
      ${module}.queue()
  """
  @behaviour ImmQueue.Worker

  require Logger

  @doc "The queue this worker consumes: {ImmQueue, queue id}. By id, so a release of this worker alone keeps ImmQueue."
  def queue, do: {ImmQueue, "${queue}"}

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
    assert ${module}.queue() == {ImmQueue, "${queue}"}
  end
end
`;

const gen_worker = (appData: AppData, { name, queue }: WorkerOpts) => {
  const app = workerApp(appData, name),
    module = workerModule(appData, name),
    dir = join(appData.AppDir || "", app);
  return Promise.all([
    gen_lib_app(appData, { app, deps: [appData.AppNameSnake], caller: "gen_worker" }),
    generateFile(
      { filename: `${app}.ex`, dir: join(dir, "lib"), content: workerEx(module, queue) },
      "gen_worker",
    ),
    generateFile(
      { filename: `${app}_test.exs`, dir: join(dir, "test"), content: workerTest(module, queue) },
      "gen_worker",
    ),
  ]);
};

export { gen_worker, workerApp, workerComponent, workerModule };
export type { WorkerOpts };
