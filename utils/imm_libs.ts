/**
 * The Immutable Elixir libraries generated projects use, each pinned to a released tag. Release a library: tag it vX.Y.Z (its mix.exs version), push the tag, then bump it here.
 *
 * @module utils/imm_libs
 * @example
 * ```ts
 * import { immLibDep } from "@/utils/imm_libs";
 * const dep = immLibDep("imm_queue");
 * ```
 */
const IMM_LIBS = {
  imm_dep_manager: "v0.0.2",
  imm_embed: "v1.1.0",
  imm_ql: "v1.1.0",
  imm_queue: "v0.0.2",
  imm_release_manager: "v0.0.8",
  imm_spec_n_swag: "v0.1.1",
} as const;

type ImmLib = keyof typeof IMM_LIBS;

const immLibDep = (lib: ImmLib) =>
  `{:${lib}, github: "Macioa/${lib}", tag: "${IMM_LIBS[lib]}"}`;

export { IMM_LIBS, immLibDep };
export type { ImmLib };
