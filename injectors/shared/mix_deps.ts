/**
 * Adds a dependency tuple to the top of a mix.exs `defp deps do [` list, once.
 *
 * DEPS_LIST_START still matches after imm_dep_manager moves the packages out of the list.
 *
 * @module injectors/shared/mix_deps
 * @example
 * ```ts
 * import { with_mix_dep } from "@/injectors/shared/mix_deps";
 * const next = with_mix_dep(`{:my_app_db, in_umbrella: true}`)(mixExs);
 * ```
 */

const DEPS_LIST_START = /(defp deps do\s*\n\s*\[)/;

const with_mix_dep = (dep: string) => (content: string) =>
  content.includes(dep) ? content : content.replace(DEPS_LIST_START, `$1\n      ${dep},`);

export { with_mix_dep, DEPS_LIST_START };
