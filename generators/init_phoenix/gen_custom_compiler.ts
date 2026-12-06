/**
 * Writes the custom Mix compiler task that builds the React UI alongside the Phoenix app.
 *
 * @module generators/init_phoenix/gen_custom_compiler
 * @example
 * ```ts
 * import { gen_custom_compiler } from "@/generators/init_phoenix/gen_custom_compiler";
 * await gen_custom_compiler(appData, "ui");
 * ```
 */
import { join } from "@/utils/path";
import { generateFile } from "@/generators/index";
import { AppData } from "@/readers/get_app_data";
import { elixirLinkDir, elixirRunCmd } from "@/generators/init_phoenix/elixir_os_helpers";

const gen_custom_compiler = async (
  { AppNameSnake, AppNameCamel, LibDir, AppDir: _AppDir }: AppData,
  uiName: string = "ui",
) => {
  const compilerPath = join(LibDir, `/lib/mix/tasks`),
    content = `
defmodule Mix.Tasks.Compile.CustomCompiler do
  @moduledoc """
  Mix compiler that runs after the Elixir compilers: prunes stale files from the _build priv copy,
  writes the Swagger spec of each app a release holds, exports the :ui config to each UI's .env,
  and builds the UIs a release holds.

  ## Examples

      # umbrella mix.exs
      compilers: Mix.compilers() ++ [:custom_compiler]
  """
  use Mix.Task.Compiler

  @impl Mix.Task.Compiler
  def run(args) do
    prune_build_priv()
    release_swagger()
    build_uis(args)
  end

  # A release (mix release, with or without components) writes the spec of each app it holds
  defp release_swagger do
    app = Mix.Project.config()[:app]
    released = "IMM_RELEASE_COMPONENTS" |> System.get_env("") |> String.split(",")

    if ${AppNameCamel}.Swagger.enabled?(:auto_swagger) and to_string(app) in released,
      do: Mix.Tasks.Swagger.Update.write(app)
  end

  # Where Mix copies priv into _build instead of linking it (Windows), it never removes files
  # deleted from the source, so a deleted migration or an old UI bundle would linger there.
  defp prune_build_priv do
    %{${AppNameSnake}: app_path} = Mix.Project.deps_paths()
    apps_dir = Path.expand(Path.join(app_path, ".."))

    apps_dir
    |> File.ls!()
    |> Enum.map(&{Path.join([apps_dir, &1, "priv"]), Path.join([Mix.Project.build_path(), "lib", &1, "priv"])})
    |> Enum.filter(fn {src, build} -> File.dir?(src) and copied_dir?(build) end)
    |> Enum.flat_map(fn {src, build} ->
      build
      |> Path.join("**")
      |> Path.wildcard(match_dot: true)
      |> Enum.filter(&File.regular?/1)
      |> Enum.reject(&File.exists?(Path.join(src, Path.relative_to(&1, build))))
    end)
    |> Enum.each(&File.rm/1)
  end

  defp copied_dir?(path), do: match?({:ok, %File.Stat{type: :directory}}, File.lstat(path))

  defp build_uis(_args) do
    # A component's release build: imm_release_manager builds the UIs it holds
    if System.get_env("IMM_RELEASE_SHAKE") == "true", do: {:ok, []}, else: build_all_uis()
  end

  defp build_all_uis do
    %{${AppNameSnake}: app_path} = Mix.Project.deps_paths()

    project_uis = [
      {"pnpm run build:${uiName}", Path.join([app_path, "./..", "${AppNameSnake}_${uiName}"]) |> Path.expand()}
    ]

    typescript_path =
      Path.join([app_path, "lib", "typescript"])
      |> Path.expand()

    # Generate env files for all UI projects
    Enum.each(project_uis, fn {_build_cmd, ui_path} ->
      ${AppNameCamel}.Tasks.ExportConfig.generate_env_file(ui_path)
    end)

    # Create symlink if paths exist
    typescript_node_modules = Path.join(typescript_path, "node_modules")
    apps_dir = Path.expand(Path.join(app_path, ".."))
    apps_node_modules = Path.join(apps_dir, "node_modules")
    
    if File.exists?(typescript_path) and File.exists?(apps_node_modules) do
      link_dir(apps_node_modules, typescript_node_modules)
      IO.puts("Symlink created: #{typescript_node_modules} -> #{apps_node_modules}")
    else
      IO.puts("Warning: TypeScript directory or apps node_modules not found, skipping symlink creation")
    end

    # Build all UI projects with retry on dependency errors. A failed build is reported but does
    # not fail the compile: generators compile before a new UI dependency is installed.
    Enum.each(project_uis, fn {build_cmd, _ui_path} ->
      build_with_retry(apps_dir, build_cmd)
    end)

    {:ok, []}
  end

${elixirRunCmd}

${elixirLinkDir}

  defp build_with_retry(apps_path, build_cmd) do
    [cmd | args] = String.split(build_cmd, " ")
    case run_cmd(cmd, args ++ ["--emptyOutDir"], stderr_to_stdout: true, cd: apps_path) do
      {output, 0} ->
        IO.puts(output)
        {:ok, []}
      {output, _exit_code} ->
        IO.puts(:stderr, output)
        
        if dependency_error?(output) do
          IO.puts("Detected dependency error, attempting clean install...")
          retry_after_clean_install(apps_path, build_cmd)
        else
          {:error, []}
        end
    end
  end

  defp retry_after_clean_install(apps_path, build_cmd) do
    case run_cmd("pnpm", ["install", "--frozen-lockfile"], stderr_to_stdout: true, cd: apps_path) do
      {install_output, 0} ->
        IO.puts("Clean install successful, retrying build...")
        IO.puts(install_output)
        
        [cmd | args] = String.split(build_cmd, " ")
        case run_cmd(cmd, args ++ ["--emptyOutDir"], stderr_to_stdout: true, cd: apps_path) do
          {retry_output, 0} ->
            IO.puts("Build successful after clean install!")
            IO.puts(retry_output)
            {:ok, []}
          {retry_output, _retry_exit_code} ->
            IO.puts(:stderr, "Build failed even after clean install:")
            IO.puts(:stderr, retry_output)
            {:error, []}
        end
      {install_output, _install_exit_code} ->
        IO.puts(:stderr, "Clean install failed:")
        IO.puts(:stderr, install_output)
        {:error, []}
    end
  end

  defp dependency_error?(output) do
    String.contains?(output, "@rollup/rollup-darwin-arm64") or 
    String.contains?(output, "Cannot find module") or
    String.contains?(output, "npm has a bug related to optional dependencies")
  end

  @impl Mix.Task.Compiler
  def manifests, do: []
end
`;

  return generateFile(
    {
      dir: compilerPath,
      filename: "custom_compiler.ex",
      content,
    },
    "gen_custom_compiler",
  );
};

export { gen_custom_compiler };
