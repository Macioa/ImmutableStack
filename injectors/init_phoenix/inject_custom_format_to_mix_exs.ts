/**
 * Adds the code extensions and the format and lint aliases from gen_custom_formatter to the umbrella mix.exs.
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
} from "../../generators/init_phoenix/gen_custom_formatter";

const inject_custom_format_to_mix_exs = async ({ UmbrellaDir }: AppData) => {
  const file = path.join(UmbrellaDir, `mix.exs`),
    injections: Injection[] = [
      [InjectType.AFTER, /use Mix\.Project\n/, `\n${CODE_EXTENSIONS}`],
      [
        InjectType.AFTER,
        /defp\s+aliases\s+do[\s\n]+\[/s,
        `\nformat: &format_all/1,\nlint: &lint_typescript/1,`,
      ],
      [InjectType.BEFORE, /\n  defp aliases do/, MIX_FORMAT_AND_LINT],
    ];

  return inject_file({ file, injections }, "inject_custom_format_to_mix_exs");
};

export { inject_custom_format_to_mix_exs };
