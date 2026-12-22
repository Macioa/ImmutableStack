/**
 * Adds blocks to config/runtime.exs before phx.new's prod block, so they apply to every env and stay clear
 * of the release injectors, which rewrite that block. A block is added once: never when the file already
 * holds its marker, nor when it has no anchor.
 *
 * @module injectors/shared/runtime_config
 * @example
 * ```ts
 * import { inject_before_prod } from "@/injectors/shared/runtime_config";
 * const block = "config :my_app, :limit, 10\n";
 * await inject_before_prod(appData, { marker: ":limit", block }, "inject_limit");
 * ```
 */
import { join } from "@/utils/path";
import { AppData } from "@/readers/get_app_data";
import { edit_once } from "@/utils/edit_once";
import { rewrite_file } from "./whole_file";

type Block = { marker: string; block: string };

const PROD_BLOCK = "if config_env() == :prod do\n";

/** The line of runtime.exs that loads <App>.Settings: blocks that read a setting go after it */
const SETTINGS_LOADED = /(\w+\.Settings\.load!\([^\n]*__DIR__\)\n)/;

const insert_once_before =
  (anchor: string, { marker, block }: Block) =>
  (content: string) =>
    content.includes(marker) || !content.includes(anchor)
      ? content
      : content.replace(anchor, () => `${block}\n${anchor}`);

const inject_before_prod = (
  { UmbrellaDir }: Pick<AppData, "UmbrellaDir">,
  block: Block,
  caller: string,
) =>
  rewrite_file(
    join(UmbrellaDir, "config", "runtime.exs"),
    insert_once_before(PROD_BLOCK, block),
    caller,
  );

/** Adds a block that reads settings, once, right after they load; throws when the project has no loader */
const inject_after_settings = (
  { UmbrellaDir }: Pick<AppData, "UmbrellaDir">,
  { marker, block }: Block,
  caller: string,
) =>
  edit_once(
    join(UmbrellaDir, "config", "runtime.exs"),
    marker,
    SETTINGS_LOADED,
    (loaded) => `${loaded}${block}`,
    caller,
  );

export { PROD_BLOCK, inject_after_settings, inject_before_prod, insert_once_before };
