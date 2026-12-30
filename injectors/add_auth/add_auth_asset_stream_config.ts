/**
 * Points <App>.AssetStream at the auth app's adapters in config/config.exs, in place of the web app's.
 *
 * @module injectors/add_auth/add_auth_asset_stream_config
 * @example
 * ```ts
 * import { add_auth_asset_stream_config } from "@/injectors/add_auth/add_auth_asset_stream_config";
 * await add_auth_asset_stream_config(apiAppData);
 * ```
 */
import { ApiAppData } from "@/generators/add_api";
import { join } from "@/utils/path";
import { rewrite_file } from "../shared/whole_file";

/** A project without AssetStream has neither name, so nothing changes */
const add_auth_asset_stream_config = ({ UmbrellaDir, AppNameCamel, ApiNameCamel }: ApiAppData) =>
  rewrite_file(
    join(UmbrellaDir, "config", "config.exs"),
    (content) =>
      content.replace(
        new RegExp(`${AppNameCamel}Web\\.AssetStream\\.(Auth|Token)`, "g"),
        `${ApiNameCamel}.AssetStream.$1`,
      ),
    "add_auth_asset_stream_config",
  );

export { add_auth_asset_stream_config };
