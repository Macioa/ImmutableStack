/**
 * Adds the code extensions and the format, lint and docs aliases from gen_custom_formatter to the
 * umbrella mix.exs, with credo (mix lint) and ex_doc (mix docs) as umbrella deps and the ExDoc
 * project config.
 *
 * @module injectors/init_phoenix/inject_custom_format_to_mix_exs
 * @example
 * ```ts
 * import { inject_custom_format_to_mix_exs } from "@/injectors/init_phoenix/inject_custom_format_to_mix_exs";
 * await inject_custom_format_to_mix_exs(appData);
 * ```
 */
import path from "path";
import { AppData } from "../../readers/get_app_data";
import { inject_file, Injection, InjectType } from "../index";
import {
  CODE_EXTENSIONS,
  MIX_FORMAT_AND_LINT,
  MIX_PROJECT_DOC,
} from "../../generators/init_phoenix/gen_custom_formatter";

const LINT_AND_DOCS_DEPS = [
  `{:credo, "~> 1.7", only: [:dev, :test], runtime: false}`,
  `{:ex_doc, "~> 0.40", only: :dev, runtime: false}`,
];

/** Into an empty or filled deps list */
const withDeps = (content: string) =>
  content.includes("{:ex_doc,")
    ? content
    : content.replace(/(defp deps do\s*\n\s*\[)(\]?)/, (_match, open: string, close: string) =>
        close
          ? `${open}\n      ${LINT_AND_DOCS_DEPS.join(",\n      ")}\n    ]`
          : `${open}\n      ${LINT_AND_DOCS_DEPS.join(",\n      ")},`,
      );

const inject_custom_format_to_mix_exs = async ({ UmbrellaDir, AppNameCamel }: AppData) => {
  const file = path.join(UmbrellaDir, `mix.exs`),
    injections: Injection[] = [
      [InjectType.BEFORE, /  use Mix\.Project\n/, MIX_PROJECT_DOC],
      [InjectType.AFTER, /use Mix\.Project\n/, `\n${CODE_EXTENSIONS}`],
      [
        InjectType.AFTER,
        /apps_path: "apps",\n/,
        `      name: "${AppNameCamel}",\n      docs: docs(),\n`,
      ],
      [InjectType.REPLACE, /[\s\S]*/, withDeps],
      [
        InjectType.AFTER,
        /defp\s+aliases\s+do[\s\n]+\[/s,
        `\nformat: &format_all/1,\nlint: &lint_all/1,\ndocs: ["docs", &typedoc/1],`,
      ],
      [InjectType.BEFORE, /\n  defp aliases do/, MIX_FORMAT_AND_LINT],
    ];

  return inject_file({ file, injections }, "inject_custom_format_to_mix_exs");
};

export { inject_custom_format_to_mix_exs };
