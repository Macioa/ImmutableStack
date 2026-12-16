/**
 * mix format and mix lint: alias functions in the umbrella mix.exs, so they run without compiling the project.
 * - mix format: Elixir (mix format) and TypeScript (one oxfmt run) at the same time
 * - mix lint: one oxlint run, then credo (.credo.exs: module docs); fails if either fails
 * - mix docs: ExDoc for the umbrella apps into doc/, then TypeDoc into doc/typescript
 *
 * One TypeScript rule set (apps/.oxfmtrc.json, apps/.oxlintrc.json) covers every JS app (a
 * package.json in apps/<app>: UIs, mobile) and each app's shared lib/typescript, found on disk,
 * so add_ui and add_mobile need no wiring.
 *
 * @module generators/init_phoenix/gen_custom_formatter
 * @example
 * ```ts
 * import { MIX_FORMAT_AND_LINT } from "@/generators/init_phoenix/gen_custom_formatter";
 * const mixExs = `${aliases}${MIX_FORMAT_AND_LINT}`;
 * ```
 */
import { elixirRunCmd } from "./elixir_os_helpers";

const MIX_FORMAT_AND_LINT = `
  # mix format: Elixir and every app's TypeScript at the same time, without compiling the project
  defp format_all(args) do
    {ts_paths, ex_paths} = Enum.split_with(args, &String.ends_with?(&1, @code_extensions))

    [
      Task.async(fn -> Mix.Tasks.Format.run(ex_paths) end),
      Task.async(fn -> apps_tool("oxfmt", typescript_targets(ts_paths)) end)
    ]
    |> Task.await_many(:infinity)
  end

  # mix lint: every app's TypeScript (oxlint, apps/.oxlintrc.json), then the Elixir (credo,
  # .credo.exs). Both run; it fails if either fails.
  defp lint_all(_args) do
    typescript = lint_typescript()
    Mix.Task.run("credo", ["--strict"])
    typescript == :ok || Mix.raise("oxlint failed")
  end

  defp lint_typescript do
    case run_cmd("pnpm", ["exec", "oxlint", "-c", ".oxlintrc.json" | typescript_dirs()],
           cd: "apps",
           stderr_to_stdout: true
         ) do
      {result, 0} -> IO.write(result)
      {result, _code} -> IO.write(result) && :error
    end
  end

  # mix docs: ExDoc for the umbrella apps into doc/, then TypeDoc (apps/typedoc.json) into
  # doc/typescript, linked from the ExDoc sidebar
  defp docs do
    [
      main: "readme",
      extras: ["README.md", typescript: [title: "TypeScript", url: "typescript/index.html"]]
    ]
  end

  # ExDoc pages load docs_config.js for their version list; one version, so an empty list
  defp typedoc(_args) do
    File.write!("doc/docs_config.js", "var versionNodes = [];\\n")
    apps_tool("typedoc", [])
  end

  # Every JS app (UIs, mobile) and each app's shared lib/typescript, relative to apps/
  defp typescript_dirs do
    (Path.wildcard("apps/*/package.json") ++ Path.wildcard("apps/*/lib/typescript"))
    |> Enum.map(&(&1 |> String.replace_suffix("/package.json", "") |> Path.relative_to("apps")))
  end

  # Code only: JSON, CSS and Markdown in these dirs keep their own layout. Given paths are relative
  # to the umbrella, while the tools run in apps/, so they are passed absolute.
  defp typescript_targets([]),
    do: Enum.map(typescript_dirs(), &"#{&1}/**/*.{ts,tsx,js,jsx,mjs,cjs}")

  defp typescript_targets(paths), do: Enum.map(paths, &Path.expand/1)

  defp apps_tool(tool, args) do
    case run_cmd("pnpm", ["exec", tool | args], cd: "apps", stderr_to_stdout: true) do
      {result, 0} -> IO.write(result)
      {result, code} -> Mix.raise("#{tool} failed with exit code #{code}:\\n#{result}")
    end
  end

${elixirRunCmd}
`;

const CODE_EXTENSIONS = `  @code_extensions [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"]
`;

export { MIX_FORMAT_AND_LINT, CODE_EXTENSIONS };
