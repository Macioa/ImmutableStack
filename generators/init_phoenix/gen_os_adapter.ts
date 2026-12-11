/**
 * Writes the OS adapter Elixir module into the app lib dir, wrapping operating system and shell calls behind one interface.
 *
 * @module generators/init_phoenix/gen_os_adapter
 * @example
 * ```ts
 * import { gen_os_adapter } from "@/generators/init_phoenix/gen_os_adapter";
 * gen_os_adapter(appData);
 * ```
 */
import { join } from "../../utils/path";
import { generateFile } from "../index";
import { AppData } from "../../readers/get_app_data";

const gen_os_adapter = async ({ AppNameCamel, LibDir }: AppData) => {
  const dir = join(LibDir, `/lib/mix/processes/`),
    content = `
if Mix.env() == :dev do
defmodule ${AppNameCamel}.OSAdapter do
  @moduledoc """
  Simple OS commands with Windows and Unix versions.

  ## Examples

      ${AppNameCamel}.OSAdapter.os_name()
      # => :windows, :darwin or :linux
      ${AppNameCamel}.OSAdapter.vite_pids()

  @root is the umbrella root, since the VM's working directory can change during compile.

  @vite_script is Vite's entry script; matching it, not just "vite", skips vitest and projects
  named like "invite". On Unix only lines whose command runs Vite from this project's apps count.
  Only this project's Vite is killed. Neither grep matches itself: the first lacks the script name,
  the second lacks the project path.
  """

  @root Path.expand("../../../../..", __DIR__)

  @doc "The OS family from :os.type/0: :win32 or :unix."
  def family, do: :os.type() |> elem(0)

  @doc "The OS as release assets usually name it: :windows, :darwin or :linux."
  def os_name do
    case :os.type() do
      {:win32, _} -> :windows
      {:unix, :darwin} -> :darwin
      _ -> :linux
    end
  end

  @doc "The CPU as release assets usually name it: :amd64 or :arm64."
  def arch do
    arch =
      case family() do
        :win32 -> System.get_env("PROCESSOR_ARCHITECTURE", "")
        _ -> to_string(:erlang.system_info(:system_architecture))
      end

    if arch |> String.downcase() |> String.contains?(["arm64", "aarch64"]), do: :arm64, else: :amd64
  end

  @doc "Opens a URL in the default browser, without waiting for it."
  def open_url(url) do
    {exe, args} =
      case os_name() do
        :windows -> {"cmd", ["/c", "start", "", url]}
        :darwin -> {"open", [url]}
        :linux -> {"xdg-open", [url]}
      end

    case System.find_executable(exe) do
      nil -> :ok
      path -> Task.start(fn -> System.cmd(path, args, stderr_to_stdout: true) end)
    end
  end

  @doc "Runs pnpm with the given args from the umbrella root as a Port."
  def open_npm(args) do
    {exe, exe_args} =
      case family() do
        :win32 -> {System.find_executable("cmd"), ["/c", "pnpm" | args]}
        _ -> {System.find_executable("pnpm"), args}
      end

    Port.open({:spawn_executable, exe}, [:binary, :hide, {:cd, @root}, {:args, exe_args}, :stderr_to_stdout])
  end

  @doc "PIDs of the Vite dev servers running from this project."
  def vite_pids do
    {output, status} =
      case family() do
        :win32 -> powershell("#{vite_query()} | ForEach-Object { $_.ProcessId }")
        _ -> System.cmd("ps", ["-eo", "pid=,args="])
      end

    if status == 0, do: output |> own_vite_lines() |> parse_pids(), else: []
  end

  @doc "Force-kills a process and, on Windows, its children."
  def kill_pid(pid) do
    case family() do
      :win32 -> System.cmd("taskkill", ["/F", "/T", "/PID", to_string(pid)], stderr_to_stdout: true)
      _ -> System.cmd("kill", ["-9", to_string(pid)], stderr_to_stdout: true)
    end
  end

  @doc "This project's Vite PIDs not in known_pids; always [] on Windows."
  @doc "Orphan Vite pids not in known_pids; Windows has none, since its slower process query can see the Vite that just started."
  def orphan_pids(known_pids) do
    case family() do
      :win32 -> []
      _ -> Enum.reject(vite_pids(), &(&1 in known_pids))
    end
  end

  @doc "Waits the given seconds in a shell, then force-kills the pids (tagged ViteTimeout)."
  def kill_after(seconds, pids) do
    cmd = "sleep #{seconds} ; kill -9 #{Enum.join(pids, " ")} #ViteTimeout"
    {_, 0} = System.cmd("bash", ["-c", cmd])
  end

  @doc "PIDs of pending kill_after/2 timers; always [] on Windows."
  def timer_pids do
    case family() do
      :win32 -> []
      _ -> unix_timer_pids()
    end
  end

  defp unix_timer_pids do
    case System.cmd("bash", ["-c", "ps aux | grep 'ViteTimeout' | grep -v grep | awk '{print $2}'"]) do
      {output, 0} -> output |> String.split("\\n") |> Enum.reject(&(&1 == ""))
      _ -> []
    end
  end

  @doc "Stops this project's Vite processes."
  @doc "Stops only this project's Vite processes."
  def stop_vite do
    case family() do
      :win32 -> powershell(stop_vite_script())
      _ -> Enum.each(vite_pids(), &kill_pid/1)
    end
  end

  @vite_script "vite/bin/vite.js"

  defp own_vite_lines(output) do
    output
    |> String.split("\\n")
    |> Enum.filter(&(String.contains?(&1, "#{@root}/apps/") and String.contains?(&1, @vite_script)))
    |> Enum.join("\\n")
  end

  @doc "Starts an OS watcher that stops Vite once the BEAM process exits, even after CTRL+C."
  @doc "Watches the BEAM from outside the VM, so cleanup still happens after CTRL+C."
  def watch_beam(beam_pid) do
    case family() do
      :win32 -> watch_beam_windows(beam_pid)
      _ -> watch_beam_unix(beam_pid)
    end
  end

  defp watch_beam_windows(beam_pid) do
    script = """
    $ProgressPreference = 'SilentlyContinue'
    while (Get-Process -Id #{beam_pid} -ErrorAction SilentlyContinue) { Start-Sleep -Seconds 2 }
    #{stop_vite_script()}
    """

    powershell(
      "Start-Process powershell -WindowStyle Hidden -ArgumentList '-NoProfile','-NonInteractive','-EncodedCommand','#{encode(script)}'"
    )
  end

  defp watch_beam_unix(beam_pid) do
    cmd = """
    while kill -0 #{beam_pid} 2>/dev/null; do
      sleep 2
    done
    ps -eo pid=,args= | grep -F "#{@root}/apps/" | grep -F "#{@vite_script}" | awk '{print $1}' | xargs kill -9 2>/dev/null
    echo "[ViteOrphanMonitor] Cleanup complete"
    """

    System.cmd("bash", ["-c", cmd], [{:stderr_to_stdout, true}])
  end

  @doc """
  Stops an OS process once this VM exits, however it exits (CTRL+C, a crash, closing
  the terminal). The watcher runs outside the VM so it outlives it.
  """
  def kill_with_beam(os_pid) do
    beam_pid = System.pid()

    case family() do
      :win32 -> kill_with_beam_windows(beam_pid, os_pid)
      _ -> Task.start(fn -> kill_with_beam_unix(beam_pid, os_pid) end)
    end
  end

  defp kill_with_beam_windows(beam_pid, os_pid) do
    script = """
    $ProgressPreference = 'SilentlyContinue'
    while (Get-Process -Id #{beam_pid} -ErrorAction SilentlyContinue) { Start-Sleep -Seconds 1 }
    Stop-Process -Id #{os_pid} -Force -ErrorAction SilentlyContinue
    """

    powershell(
      "Start-Process powershell -WindowStyle Hidden -ArgumentList '-NoProfile','-NonInteractive','-EncodedCommand','#{encode(script)}'"
    )
  end

  defp kill_with_beam_unix(beam_pid, os_pid) do
    cmd = """
    while kill -0 #{beam_pid} 2>/dev/null; do
      sleep 1
    done
    kill #{os_pid} 2>/dev/null
    """

    System.cmd("bash", ["-c", cmd], stderr_to_stdout: true)
  end

  defp parse_pids(output) do
    output
    |> String.split("\\n")
    |> Enum.flat_map(fn line ->
      case Regex.run(~r/^(\\d+)/, String.trim(line)) do
        [_, pid] -> [String.to_integer(pid)]
        _ -> []
      end
    end)
  end

  defp stop_vite_script do
    "#{vite_query()} | ForEach-Object { taskkill /F /T /PID $_.ProcessId 2>$null | Out-Null }"
  end

  defp vite_query do
    apps = @root |> Path.join("apps") |> String.replace("\\\\", "/") |> String.downcase()

    """
    Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object {
      $c = ([string]$_.CommandLine).Replace('\\\\', '/').ToLower()
      $c.Contains('#{apps}/') -and $c.Contains('#{@vite_script}')
    }
    """
    |> String.trim()
  end

  defp powershell(script) do
    System.cmd(
      "powershell",
      ["-NoProfile", "-NonInteractive", "-EncodedCommand", encode(script)],
      stderr_to_stdout: true
    )
  end

  defp encode(script) do
    script |> :unicode.characters_to_binary(:utf8, {:utf16, :little}) |> Base.encode64()
  end
end
end
`;

  return generateFile({ dir, filename: "os_adapter.ex", content }, "gen_os_adapter");
};

export { gen_os_adapter };
