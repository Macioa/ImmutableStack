/**
 * Makes `mix deps.get` in the umbrella also run `pnpm install` in apps/, unless SKIP_UI_INSTALL is set.
 *
 * @module injectors/init_phoenix/inject_deps_get_aliases_to_mix_exs
 * @example
 * ```ts
 * import { inject_deps_get_aliases_to_mix_exs } from "@/injectors/init_phoenix/inject_deps_get_aliases_to_mix_exs";
 * await inject_deps_get_aliases_to_mix_exs(appData, "ui");
 * ```
 */
import path from "path";
import { inject_file, Injection, InjectType } from "../index";
import { AppData } from "../../readers/get_app_data";

const inject_deps_get_aliases_to_mix_exs = async (
  { AppNameSnake: _AppNameSnake, UmbrellaDir }: AppData,
  _uiName: string = "ui",
) => {
  const file = path.join(UmbrellaDir, `mix.exs`),
    injections: Injection[] = [
      [
        InjectType.BEFORE,
        /defp\s+aliases\s+do[\s\n]+\[/,
        `
  defp npm_install(_) do
    unless System.get_env("SKIP_UI_INSTALL"), do: Mix.shell().cmd("pnpm install", cd: "apps")
  end\n\n
`,
      ],
      [
        InjectType.AFTER,
        /defp\s+aliases\s+do[\s\n]+\[/,
        `\n"deps.get": ["deps.get", &npm_install/1],`,
      ],
    ];

  return inject_file({ file, injections }, "inject_deps_get_aliases_to_mix_exs");
};

export { inject_deps_get_aliases_to_mix_exs };
