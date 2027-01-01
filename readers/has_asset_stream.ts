/**
 * True when init gave the project <App>.AssetStream. Projects made before it have none.
 *
 * @module readers/has_asset_stream
 * @example
 * ```ts
 * import { has_asset_stream } from "@/readers/has_asset_stream";
 * if (has_asset_stream(appData)) await add_auth_asset_stream(apiAppData);
 * ```
 */
import { existsSync } from "fs";
import { join } from "@/utils/path";
import { AppData } from "@/readers/get_app_data";

const has_asset_stream = ({ LibDir, AppNameSnake }: Pick<AppData, "LibDir" | "AppNameSnake">) =>
  existsSync(join(LibDir, `lib/${AppNameSnake}/asset_stream.ex`));

export { has_asset_stream };
