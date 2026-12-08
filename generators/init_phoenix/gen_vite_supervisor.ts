/**
 * Writes the Elixir supervisor that runs the Vite dev server for a UI alongside Phoenix.
 *
 * @module generators/init_phoenix/gen_vite_supervisor
 * @example
 * ```ts
 * import { gen_vite_supervisor } from "@/generators/init_phoenix/gen_vite_supervisor";
 * gen_vite_supervisor(appData, "ui");
 * ```
 */
import { join } from "../../utils/path";
import { generateFile } from "../index";
import { AppData } from "../../readers/get_app_data";

const gen_vite_supervisor = async ({ AppNameCamel, AppNameSnake, LibDir }: AppData, uiName: string = "ui") => {
  const supervisorPath = join(LibDir, `/lib/mix/processes/`),
    content = `
if Mix.env() == :dev do
defmodule ${AppNameCamel}.ViteDevSupervisor do
  @moduledoc """
  Dev only: starts each UI's Vite dev server, restarts servers that exit, and stops the Vite
  processes it left behind when the web app stops. Under \`mix phx.server\` it also opens each
  UI (at the URL Vite prints), the LiveDashboard and Swagger UI in the browser, once per run.
  Set \`NO_BROWSER=1\` to skip that.

  ## Examples

      # Started by the web app's application in dev
      children = [{${AppNameCamel}.ViteDevSupervisor, []}]
  """
  use GenServer

  @ui_names ["${uiName}"]
  @timeout_sec 10
  @type state :: %{
          vite_servers: %{String.t() => nil | Port.t()},
          existing_vite_pids: [Integer.t()],
          timeout: nil | PID.t(),
          opened: [String.t()]
        }
  @init_state %{vite_servers: %{}, existing_vite_pids: [], timeout: nil, opened: []}
  @web_app :${AppNameSnake}_web
  @endpoint ${AppNameCamel}Web.Endpoint
  @server_paths ["/dev/dashboard", "/swaggerui"]

  @doc "The default server state merged with the given map."
  def init_state(map) when is_map(map), do: Map.merge(@init_state, map)

  @doc "Starts the Vite dev supervisor, registered under its module name."
  def start_link(_), do: GenServer.start(__MODULE__, nil, name: __MODULE__)

  @impl true
  def init(_) do
    existing_vite_pids = get_vite_processes()
    Process.flag(:trap_exit, true)
    Process.link(self())

    # Kill existing vite servers for all UIs
    Enum.each(@ui_names, fn ui_name ->
      Process.whereis(String.to_atom("vite_server_#{ui_name}")) |> kill
    end)

    state =
      %{existing_vite_pids: existing_vite_pids}
      |> init_state()
      |> start_all_dev_servers()
      |> start_timeout()

    # Start periodic health checks
    Process.send_after(self(), :restart, @timeout_sec * 1000)
    if open_browser?(), do: Process.send_after(self(), :open_server, 2000)

    # Start orphan monitor to ensure cleanup even if CTRL+C doesn't reach us
    start_orphan_monitor()

    {:ok, state}
  end

  @impl true
  def terminate(_reason, state) do
    IO.puts("[ViteDevSupervisor] terminate called")

    if state.timeout, do: Task.shutdown(state.timeout)

    cleanup_all_vite_processes()
    IO.puts("[ViteDevSupervisor] cleanup complete")
    :ok
  end

  @impl true
  def handle_info(:restart, state) do
    # Check if servers are still alive and only restart if needed
    alive_servers = filter_alive_servers(state.vite_servers)
    dead_count = map_size(state.vite_servers) - map_size(alive_servers)

    if dead_count > 0 do
      IO.puts("[ViteDevSupervisor] Detected #{dead_count} dead server(s), restarting...")
      Process.send_after(self(), :restart, @timeout_sec * 1000)
      {:noreply, restart_timeout(%{state | vite_servers: alive_servers})}
    else
      # All servers healthy, just reschedule check
      Process.send_after(self(), :restart, @timeout_sec * 1000)
      {:noreply, state}
    end
  end

  def handle_info({_port, {:data, data}}, state) do
    # Forward stdout/stderr to console, and open each UI at the URL Vite reports
    IO.write(data)
    {:noreply, data |> vite_url() |> open_once(state)}
  end

  def handle_info(:open_server, state) do
    base = server_url()
    {:noreply, Enum.reduce(@server_paths, state, &open_once(base <> &1, &2))}
  end

  def handle_info({:EXIT, port, _reason}, %{vite_servers: servers} = state) when is_port(port) do
    # Server died, trigger immediate restart check
    Process.send_after(self(), :restart, 0)
    new_servers = servers |> Enum.reject(fn {_, p} -> p == port end) |> Enum.into(%{})
    {:noreply, %{state | vite_servers: new_servers}}
  end

  def handle_info({:EXIT, pid, _reason}, state) when pid == self() do
    IO.puts("[ViteDevSupervisor] GenServer exiting, cleaning up")
    cleanup_all_vite_processes()
    {:stop, :normal, state}
  end

  def handle_info({ref, _result}, %{timeout: %Task{ref: ref}} = state), do: {:noreply, state}

  def handle_info({:DOWN, ref, :process, _pid, _reason}, %{timeout: %Task{ref: ref}} = state),
    do: {:noreply, state}

  def handle_info(msg, state) do
    IO.inspect(msg, label: :unhandled_info)
    {:noreply, state}
  end

  defp open_browser?,
    do: Application.get_env(:phoenix, :serve_endpoints, false) and System.get_env("NO_BROWSER") in [nil, ""]

  defp vite_url(data) do
    plain = String.replace(data, ~r/\\e\\[[0-9;]*m/, "")

    case Regex.run(~r/Local:\\s+(http\\S+)/, plain) do
      [_, url] -> url
      _ -> nil
    end
  end

  defp open_once(nil, state), do: state

  defp open_once(url, %{opened: opened} = state) do
    if url in opened or not open_browser?(), do: state, else: open(url, state)
  end

  defp open(url, %{opened: opened} = state) do
    IO.puts("[ViteDevSupervisor] opening #{url}")
    ${AppNameCamel}.OSAdapter.open_url(url)
    %{state | opened: [url | opened]}
  end

  defp server_url do
    port = @web_app |> Application.get_env(@endpoint, []) |> Keyword.get(:http, []) |> Keyword.get(:port, 4000)
    "http://localhost:#{port}"
  end

  defp restart_timeout(state = %{timeout: timeout}) do
    # Only start servers if we don't have any alive ones
    alive_servers = filter_alive_servers(state.vite_servers)
    has_live_servers = map_size(alive_servers) > 0

    if has_live_servers do
      # Just update the state with alive servers, no restart needed
      %{state | vite_servers: alive_servers}
    else
      # No live servers, restart them and setup timeout
      next_state = if timeout, do: cancel_timeout(state), else: state
      restarted_state = next_state |> start_all_dev_servers()
      IO.puts("[ViteDevSupervisor] Restarted all vite servers")
      start_timeout(restarted_state)
    end
  end

  defp filter_alive_servers(servers) do
    servers |> Enum.filter(fn {_, port} -> alive_port?(port) end) |> Enum.into(%{})
  end

  defp alive_port?(nil), do: false

  defp alive_port?(port) do
    info = Port.info(port)
    info != nil && Keyword.get(info, :os_pid) != nil
  end

  defp start_all_dev_servers(state) do
    new_servers =
      Enum.reduce(@ui_names, %{}, fn ui_name, acc ->
        atom_name = String.to_atom("vite_server_#{ui_name}")
        if existing = Process.whereis(atom_name), do: cleanup_port(atom_name, existing)

        port =
          ${AppNameCamel}.OSAdapter.open_npm(["--dir", "apps", "run", "dev:#{ui_name}"])

        Process.register(port, atom_name)
        Process.link(port)
        Map.put(acc, ui_name, port)
      end)

    %{state | vite_servers: new_servers}
  end

  defp cleanup_port(atom_name, port) do
    kill(port)
    Process.unregister(atom_name)
  rescue
    ArgumentError -> :ok
  end

  defp start_timeout(state = %{existing_vite_pids: pids, vite_servers: servers}) do
    new_pids =
      servers
      |> Map.values()
      |> Enum.flat_map(fn port ->
        case Port.info(port) do
          nil -> []
          info -> [Keyword.get(info, :os_pid)]
        end
      end)
      |> Enum.filter(& &1)
      |> Enum.uniq()

    updated_pids = (pids ++ new_pids) |> Enum.uniq()
    orphaned_pids = ${AppNameCamel}.OSAdapter.orphan_pids(updated_pids)

    if orphaned_pids != [] do
      timeout = Task.async(fn -> ${AppNameCamel}.OSAdapter.kill_after(@timeout_sec + 0.15, orphaned_pids) end)
      %{state | timeout: timeout, existing_vite_pids: updated_pids}
    else
      %{state | existing_vite_pids: updated_pids}
    end
  end

  defp cancel_timeout(state = %{timeout: timeout}) do
    Task.shutdown(timeout)

    ${AppNameCamel}.OSAdapter.timer_pids() |> Enum.each(&kill/1)

    %{state | timeout: nil}
  end

  defp get_vite_processes, do: ${AppNameCamel}.OSAdapter.vite_pids()

  defp kill(nil), do: :ok

  defp kill(port) when is_port(port) do
    port |> Port.info() |> Keyword.get(:os_pid) |> kill()
  end

  defp kill(pid) when is_integer(pid) or is_binary(pid), do: ${AppNameCamel}.OSAdapter.kill_pid(pid)
  defp kill(pid) when is_pid(pid), do: Process.exit(pid, :kill)
  defp kill(_), do: :ok

  defp cleanup_all_vite_processes, do: ${AppNameCamel}.OSAdapter.stop_vite()

  # Start an external monitoring process using an inline script
  # This MUST be external to survive CTRL+C which kills the entire VM
  defp start_orphan_monitor do
    beam_pid = :os.getpid() |> List.to_string()
    os_type = :os.type()

    # Launch external monitor process
    spawn(fn ->
      ${AppNameCamel}.OSAdapter.watch_beam(beam_pid)
    end)

    IO.puts(
      "[ViteDevSupervisor] Started external orphan monitor (monitoring beam: #{beam_pid}, OS: #{inspect(os_type)})"
    )
  end
end
end
`;

  return generateFile(
    {
      dir: supervisorPath,
      filename: "vite_dev_supervisor.ex",
      content,
    },
    "gen_vite_supervisor",
  );
};

export { gen_vite_supervisor };
