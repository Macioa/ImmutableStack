/**
 * Umbrella mix.exs dependency aliases: `mix deps.get` also runs `pnpm install` in apps/ (unless
 * SKIP_UI_INSTALL is set), and `mix deps.update` updates the Mix deps (all of them, or the names
 * given) and the pnpm packages. `--phoenix` updates only the Mix deps, `--npm` only the pnpm packages.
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

const ALIASES_START = /defp\s+aliases\s+do[\s\n]+\[/;

const DEPS_FUNCTIONS = `
  defp npm_install(_) do
    unless System.get_env("SKIP_UI_INSTALL"), do: Mix.shell().cmd("pnpm install", cd: "apps")
  end

  defp deps_update(args) do
    mix_args = args -- ["--phoenix", "--npm"]
    mix? = "--phoenix" in args or "--npm" not in args
    npm? = "--npm" in args or "--phoenix" not in args

    if mix?, do: Mix.Tasks.Deps.Update.run(if(mix_args == [], do: ["--all"], else: mix_args))
    if npm?, do: Mix.shell().cmd("pnpm update", cd: "apps")
  end\n\n
`;

const DEPS_ALIASES = `\n"deps.get": ["deps.get", &npm_install/1],\n"deps.update": &deps_update/1,`;

const inject_deps_get_aliases_to_mix_exs = async (
  { AppNameSnake: _AppNameSnake, UmbrellaDir }: AppData,
  _uiName: string = "ui",
) => {
  const file = path.join(UmbrellaDir, `mix.exs`),
    injections: Injection[] = [
      [InjectType.BEFORE, ALIASES_START, DEPS_FUNCTIONS],
      [InjectType.AFTER, ALIASES_START, DEPS_ALIASES],
    ];

  return inject_file({ file, injections }, "inject_deps_get_aliases_to_mix_exs");
};

export { inject_deps_get_aliases_to_mix_exs };
