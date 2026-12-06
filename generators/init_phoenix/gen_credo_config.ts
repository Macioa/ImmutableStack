/**
 * Writes the umbrella's credo setup, run by `mix lint`: .credo.exs (Credo's ModuleDoc check plus
 * the project's own) and credo/checks/module_doc_examples.ex, a check that reports a module whose
 * @moduledoc is missing, false, or has no `## Examples` section. An app's own .credo.exs (the
 * auth app's Ithibati checks) keeps running from that app.
 *
 * @module generators/init_phoenix/gen_credo_config
 * @example
 * ```ts
 * import { gen_credo_config } from "@/generators/init_phoenix/gen_credo_config";
 * await gen_credo_config(appData);
 * ```
 */
import path from "path";
import { generateFile } from "../index";
import { AppData } from "../../readers/get_app_data";

const credoConfig = ({
  AppNameCamel,
}: AppData) => `# Credo for the umbrella, run by \`mix lint\`: every module in apps/*/lib has a @moduledoc with a
# purpose and an \`## Examples\` section. Tests, config, mix.exs and migrations sit outside apps/*/lib.
# An app's own .credo.exs (the auth app's Ithibati checks) still runs from that app.
%{
  configs: [
    %{
      name: "default",
      files: %{
        included: ["apps/*/lib/", "credo/"],
        excluded: [~r"/_build/", ~r"/deps/", ~r"/node_modules/", ~r"/lib/typescript/"]
      },
      requires: ["credo/checks/*.ex"],
      strict: true,
      checks: %{
        enabled: [
          {Credo.Check.Readability.ModuleDoc, [ignore_names: []]},
          {${AppNameCamel}.Credo.ModuleDocExamples, []}
        ]
      }
    }
  ]
}
`;

const moduleDocExamplesCheck = ({
  AppNameCamel,
}: AppData) => `defmodule ${AppNameCamel}.Credo.ModuleDocExamples do
  @moduledoc """
  Credo check: every module documents itself with a \`@moduledoc\` that holds its purpose and an
  \`## Examples\` section. Reports a module whose \`@moduledoc\` is missing, \`false\`, or has no
  \`## Examples\` heading. Enabled in the umbrella \`.credo.exs\` and run by \`mix lint\`.

  ## Examples

      # .credo.exs
      %{
        configs: [
          %{
            name: "default",
            requires: ["credo/checks/*.ex"],
            checks: %{enabled: [{${AppNameCamel}.Credo.ModuleDocExamples, []}]}
          }
        ]
      }
  """
  use Credo.Check,
    base_priority: :normal,
    category: :readability,
    explanations: [
      check: """
      Every module starts with a \`@moduledoc\`: a sentence on its purpose, then an
      \`## Examples\` section showing how it is called, used or mounted.
      """
    ]

  @impl true
  def run(%SourceFile{} = source_file, params) do
    issue_meta = IssueMeta.for(source_file, params)
    Credo.Code.prewalk(source_file, &traverse(&1, &2, issue_meta))
  end

  defp traverse({:defmodule, meta, [name, [do: body]]} = ast, issues, issue_meta),
    do: {ast, issues_for(moduledoc(body), name, meta, issue_meta) ++ issues}

  defp traverse(ast, issues, _issue_meta), do: {ast, issues}

  # The module's own @moduledoc, not a nested module's
  defp moduledoc({:__block__, _, exprs}), do: Enum.find_value(exprs, :missing, &moduledoc_attr/1)
  defp moduledoc(expr), do: moduledoc_attr(expr) || :missing

  defp moduledoc_attr({:@, _, [{:moduledoc, _, [value]}]}), do: {:doc, doc_text(value)}
  defp moduledoc_attr(_expr), do: nil

  defp doc_text(text) when is_binary(text), do: text
  defp doc_text({:<<>>, _, parts}), do: parts |> Enum.filter(&is_binary/1) |> Enum.join()
  defp doc_text({sigil, _, [doc, _]}) when sigil in [:sigil_S, :sigil_s], do: doc_text(doc)
  defp doc_text(value), do: value

  defp issues_for({:doc, text}, name, meta, issue_meta) when is_binary(text) do
    if text =~ ~r/^\\s*## Examples\\s*$/m,
      do: [],
      else: [issue(issue_meta, meta, name, "has no \`## Examples\` section in its @moduledoc")]
  end

  defp issues_for({:doc, false}, name, meta, issue_meta),
    do: [issue(issue_meta, meta, name, "hides its docs with \`@moduledoc false\`")]

  defp issues_for({:doc, _computed}, _name, _meta, _issue_meta), do: []

  defp issues_for(:missing, name, meta, issue_meta),
    do: [issue(issue_meta, meta, name, "has no @moduledoc")]

  defp issue(issue_meta, meta, name, problem) do
    module = Macro.to_string(name)

    format_issue(issue_meta,
      message:
        "Module #{module} #{problem}: give it a purpose sentence and an \`## Examples\` section.",
      trigger: module,
      line_no: meta[:line]
    )
  end
end
`;

const gen_credo_config = async (appData: AppData) => {
  const { UmbrellaDir } = appData;
  return Promise.all([
    generateFile(
      { dir: UmbrellaDir, filename: ".credo.exs", content: credoConfig(appData) },
      "gen_credo_config",
    ),
    generateFile(
      {
        dir: path.join(UmbrellaDir, "credo", "checks"),
        filename: "module_doc_examples.ex",
        content: moduleDocExamplesCheck(appData),
      },
      "gen_credo_config",
    ),
  ]);
};

export { gen_credo_config };
