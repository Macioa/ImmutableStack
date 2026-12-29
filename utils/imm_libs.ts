/**
 * The Immutable libraries generated projects use, each pinned to a released tag. Release a library: tag it vX.Y.Z (its mix.exs or package.json version), push the tag, then bump it here.
 *
 * @module utils/imm_libs
 * @example
 * ```ts
 * import { immLibDep } from "@/utils/imm_libs";
 * const dep = immLibDep("imm_queue");
 * ```
 */
const IMM_LIBS = {
  imm_asset_stream_ex: "v0.1.0",
  imm_asset_stream_ts: "v0.1.0",
  imm_dep_manager: "v0.0.3",
  imm_embed: "v1.1.0",
  imm_ql: "v1.1.0",
  imm_queue: "v1.0.1",
  imm_release_manager: "v0.0.9",
  imm_spec_n_swag: "v0.1.1",
} as const;

type ImmLib = keyof typeof IMM_LIBS;

const immLibDep = (lib: ImmLib) => `{:${lib}, github: "Macioa/${lib}", tag: "${IMM_LIBS[lib]}"}`;

/** The same for a TypeScript library, as its version in package.json */
const immPackage = (lib: ImmLib) => `github:Macioa/${lib}#${IMM_LIBS[lib]}`;

export { IMM_LIBS, immLibDep, immPackage };
export type { ImmLib };
