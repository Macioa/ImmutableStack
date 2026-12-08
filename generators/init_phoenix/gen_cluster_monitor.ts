/**
 * Writes the ClusterMonitor GenServer, which watches cluster node events and emits telemetry.
 *
 * @module generators/init_phoenix/gen_cluster_monitor
 * @example
 * ```ts
 * import { gen_cluster_monitor } from "@/generators/init_phoenix/gen_cluster_monitor";
 * await gen_cluster_monitor(appData);
 * ```
 */
import { join } from "../../utils/path";
import { generateFile } from "..";
import { AppData } from "../../readers/get_app_data";

const gen_cluster_monitor = async ({ LibDir, AppNameCamel, AppNameSnake }: AppData) => {
  const filename = "cluster_monitor.ex",
    dir = join(LibDir || "", "lib", AppNameSnake),
    content = `defmodule ${AppNameCamel}.ClusterMonitor do
  @moduledoc """
  Monitors cluster node events and emits telemetry.

  ## Examples

      # Started by ${AppNameCamel}.Application; logs and emits telemetry as nodes join or leave
      children = [${AppNameCamel}.ClusterMonitor]
      :telemetry.attach("nodes", [:cluster, :node, :up], fn _event, _measure, meta, _ -> IO.inspect(meta) end, nil)
  """
  use GenServer

  @doc "Starts the cluster monitor, registered under its module name."
  def start_link(opts \\\\ []) do
    GenServer.start_link(__MODULE__, opts, name: __MODULE__)
  end

  def init(_opts) do
    :net_kernel.monitor_nodes(true)
    {:ok, %{}}
  end

  def handle_info({:nodeup, node}, state) do
    :telemetry.execute([:${AppNameSnake}, :cluster, :nodeup], %{count: 1}, %{node: node})
    {:noreply, state}
  end

  def handle_info({:nodedown, node}, state) do
    :telemetry.execute([:${AppNameSnake}, :cluster, :nodedown], %{count: 1}, %{node: node})
    {:noreply, state}
  end
end`;

  return generateFile({ filename, dir, content }, "gen_cluster_monitor");
};

export { gen_cluster_monitor };
