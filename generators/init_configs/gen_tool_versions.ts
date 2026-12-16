/**
 * Writes .tool-versions pinning the Erlang, Elixir and Node versions the project was generated with, so mise and asdf agree and the shared dep cache stays valid.
 *
 * @module generators/init_configs/gen_tool_versions
 * @example
 * ```ts
 * import { gen_tool_versions } from "@/generators/init_configs/gen_tool_versions";
 * await gen_tool_versions(appData);
 * ```
 */
import { generateFile } from "..";
import { AppData } from "../../readers/get_app_data";

/**
 * Pins the toolchain the project was generated with (versions.sh, via applyPinnedVersions), so
 * mise and asdf use the same Erlang/Elixir/Node in every shell and the shared dep cache stays valid
 */
const toolVersions = ({
  MISE_ERLANG_VERSION,
  MISE_ELIXIR_VERSION,
  MISE_NODE_VERSION,
}: NodeJS.ProcessEnv) =>
  [
    ["erlang", MISE_ERLANG_VERSION],
    ["elixir", MISE_ELIXIR_VERSION],
    ["nodejs", MISE_NODE_VERSION],
  ]
    .filter(([, version]) => version)
    .map(([tool, version]) => `${tool} ${version}`)
    .join("\n") + "\n";

const gen_tool_versions = ({ UmbrellaDir }: AppData) =>
  generateFile(
    { dir: UmbrellaDir, filename: ".tool-versions", content: toolVersions(process.env) },
    "gen_tool_versions",
  );

export { gen_tool_versions };
