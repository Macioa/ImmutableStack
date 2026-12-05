/*
** mix format and mix lint **
    One set of TypeScript rules (apps/.oxfmtrc.json, apps/.oxlintrc.json) covers every UI and the
    shared lib/typescript:
      - mix format: Elixir (mix format) and TypeScript (one oxfmt run over every dir) at the same time
      - mix lint: one oxlint run over the same dirs
    add_ui adds its UI to typescript_dirs/0 (inject_ui_to_custom_formatter).
*/
import { join } from "../../utils/path";
import { generateFile } from "../index";
import { AppData } from "../../readers/get_app_data";
import { elixirRunCmd } from "./elixir_os_helpers";

const formatterTask = (AppNameSnake: string, uiName: string) => `
defmodule Mix.Tasks.CustomFormatter do
  use Mix.Task

  @shortdoc "Formats Elixir and every app's TypeScript at the same time"

  def run(args \\\\ []) do
    IO.puts("Immutable Formatter")

    {ts_paths, ex_paths} =
      Enum.split_with(args, fn path ->
        String.contains?(path, "apps/${AppNameSnake}_${uiName}") || String.ends_with?(path, ".ts") ||
          String.ends_with?(path, ".tsx")
      end)

    [
      Task.async(fn -> Mix.Task.run("format", ex_paths) end),
      Task.async(fn -> format_typescript(ts_paths) end)
    ]
    |> Task.await_many(:infinity)

    IO.puts("Complete.")
  end

  @doc "Every UI and the shared lib/typescript, relative to apps/"
  def typescript_dirs do
    format_dirs = ["${AppNameSnake}_${uiName}", "${AppNameSnake}/lib/typescript"] |> Enum.uniq()
    Enum.filter(format_dirs, &File.dir?(Path.join("apps", &1)))
  end

  @doc "Runs a tool from apps/node_modules once over the given targets"
  def run_apps_tool(tool, args) do
    case run_cmd("pnpm", ["exec", tool | args], cd: "./apps", stderr_to_stdout: true) do
      {result, 0} ->
        IO.write(result)
        :ok

      {result, exit_code} ->
        IO.puts(:stderr, "#{tool} failed with exit code #{exit_code}:")
        IO.puts(:stderr, result)
        :error
    end
  end

  # Code only: oxfmt would also rewrite the JSON, CSS and Markdown in these dirs
  defp code_files(dir), do: "#{dir}/**/*.{ts,tsx,js,jsx,mjs,cjs}"

  # Given paths are relative to the umbrella: oxfmt runs in apps/, so they are passed absolute
  defp format_typescript([]), do: run_apps_tool("oxfmt", Enum.map(typescript_dirs(), &code_files/1))
  defp format_typescript(paths), do: run_apps_tool("oxfmt", Enum.map(paths, &Path.expand/1))

${elixirRunCmd}
end
`;

const lintTask = `
defmodule Mix.Tasks.CustomLint do
  use Mix.Task

  @shortdoc "Lints every app's TypeScript with apps/.oxlintrc.json"

  def run(_args) do
    IO.puts("Linting TypeScript...")

    Mix.Tasks.CustomFormatter.run_apps_tool(
      "oxlint",
      ["-c", ".oxlintrc.json" | Mix.Tasks.CustomFormatter.typescript_dirs()]
    )
  end
end
`;

const gen_custom_formatter = async ({ AppNameSnake, LibDir }: AppData, uiName: string = "ui") => {
  const formatterPath = join(LibDir, `/lib/mix/tasks/`);

  return [
    await generateFile(
      {
        dir: formatterPath,
        filename: "custom_formatter.ex",
        content: formatterTask(AppNameSnake, uiName),
      },
      "gen_custom_formatter",
    ),
    await generateFile(
      { dir: formatterPath, filename: "custom_lint.ex", content: lintTask },
      "gen_custom_formatter",
    ),
  ].flat();
};

export { gen_custom_formatter };
