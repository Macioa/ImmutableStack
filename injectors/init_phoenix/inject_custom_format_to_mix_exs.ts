import path from "path";
import { AppData } from "../../readers/get_app_data";
import { inject_file, Injection, InjectType } from "../index";

const inject_custom_format_to_mix_exs = async ({ UmbrellaDir }: AppData) => {
  const file = path.join(UmbrellaDir, `mix.exs`),
    injections: Injection[] = [
      [
        InjectType.AFTER,
        /defp\s+aliases\s+do[\s\n]+\[/s,
        `\nformat: "custom_formatter",\nlint: "custom_lint",`,
      ],
    ];

  return inject_file({ file, injections }, "inject_custom_format_to_mix_exs");
};

export { inject_custom_format_to_mix_exs };
