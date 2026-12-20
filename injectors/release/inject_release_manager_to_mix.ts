/**
 * Adds the imm_release_manager dependency and a `release: "imm.release"` alias to the umbrella mix.exs.
 *
 * @module injectors/release/inject_release_manager_to_mix
 * @example
 * ```ts
 * import { inject_release_manager_to_mix } from "@/injectors/release/inject_release_manager_to_mix";
 * await inject_release_manager_to_mix(appData);
 * ```
 */
import { join } from "@/utils/path";
import { immLibDep } from "@/utils/imm_libs";
import { inject_file, Injection, InjectType as T } from "..";
import { AppData } from "@/readers/get_app_data";

const DEP = immLibDep("imm_release_manager");

/**
 * imm_release_manager builds the releases: `mix release` (every component) or `mix release <component>`
 */
const withDep = (content: string) =>
  content.includes(":imm_release_manager")
    ? content
    : content.replace(/defp deps do\s*\n\s*\[(\]?)/, (_match, close: string) =>
        close ? `defp deps do\n    [${DEP}]` : `defp deps do\n    [\n      ${DEP},`,
      );

const withAlias = (content: string) =>
  content.includes(`release: "imm.release"`)
    ? content
    : content.replace(/(\n(\s*)setup: \[[^\]]*\],\n)/, `$1$2release: "imm.release",\n`);

const inject_release_manager_to_mix = ({ UmbrellaDir }: AppData) => {
  const injections: Injection[] = [
    [T.REPLACE, /[\s\S]*/, (content: string) => withAlias(withDep(content))],
  ];
  return inject_file(
    { file: join(UmbrellaDir || "", "mix.exs"), injections },
    "inject_release_manager_to_mix",
  );
};

export { inject_release_manager_to_mix };
