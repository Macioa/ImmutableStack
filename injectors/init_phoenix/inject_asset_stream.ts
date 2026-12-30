/**
 * Wires <App>.AssetStream in: its adapters in config.exs, where files are kept in runtime.exs, and the
 * routes that grant a download, send the bytes and answer the edge function.
 *
 * @module injectors/init_phoenix/inject_asset_stream
 * @example
 * ```ts
 * import { inject_asset_stream } from "@/injectors/init_phoenix/inject_asset_stream";
 * await inject_asset_stream(appData);
 * ```
 */
import { AppData } from "@/readers/get_app_data";
import { edit_once } from "@/utils/edit_once";
import { join } from "@/utils/path";
import { web_dir } from "../shared/app_dirs";
import { API_SCOPE } from "../shared/router_scopes";
import { inject_after_settings } from "../shared/runtime_config";

const CALLER = "inject_asset_stream";
const JSON_LIBRARY = /# Use Jason for JSON parsing in Phoenix\n/;
const API_SCOPE_WHOLE = new RegExp(`${API_SCOPE.source}[\\s\\S]*?\\n  end\\n`, "m");

const adapters = ({
  AppNameSnake,
  AppNameCamel,
}: AppData) => `# Private file downloads (${AppNameCamel}.AssetStream). config/runtime.exs sets where the files are
config :${AppNameSnake}, ${AppNameCamel}.AssetStream,
  auth: ${AppNameCamel}Web.AssetStream.Auth,
  token: ${AppNameCamel}Web.AssetStream.Token,
  catalog: ${AppNameCamel}.AssetStream.Catalog,
  definition: ${AppNameCamel}.AssetStream.Definition

config :ex_aws, http_client: ExAws.Request.Req

`;

const storage = ({ AppNameSnake, AppNameCamel }: AppData) => `
# Asset files (external_service_keys/assets.exs): in the private S3 bucket ASSET_BUCKET, or without
# one in ASSET_DIR on this computer. ASSET_EDGE_URL sends downloads through the edge function.
# A page that reads from S3 or the edge needs that origin in CSP_CONNECT_SRC.
asset = &${AppNameCamel}.Settings.get("ASSET_#{&1}")
asset_dir = if config_env() == :test, do: "../tmp/assets", else: "../storage"

if asset.("BUCKET") do
  config :waffle, storage: Waffle.Storage.S3, bucket: asset.("BUCKET")

  config :ex_aws,
    region: ${AppNameCamel}.Settings.get("AWS_REGION", "us-east-1"),
    access_key_id: [${AppNameCamel}.Settings.get("AWS_ACCESS_KEY_ID"), :instance_role],
    secret_access_key: [${AppNameCamel}.Settings.get("AWS_SECRET_ACCESS_KEY"), :instance_role]
else
  config :waffle,
    storage: Waffle.Storage.Local,
    storage_dir_prefix: asset.("DIR") || Path.expand(asset_dir, __DIR__)
end

config :${AppNameSnake},
       ${AppNameCamel}.AssetStream,
       (cond do
          asset.("EDGE_URL") ->
            [via: :edge, edge_url: asset.("EDGE_URL"), edge_secret: asset.("EDGE_SECRET")]

          asset.("BUCKET") ->
            [via: :s3]

          true ->
            [via: :server]
        end)
`;

/** Grants go through :api, so they need a sign-in once add_auth is there. The others check a token */
const routes = ({ AppNameCamel }: AppData) => `
  scope "/api/assets" do
    pipe_through(:api)
    forward("/grants", ImmAssetStream.Plug.Grants, assets: ${AppNameCamel}.AssetStream)
  end

  scope "/assets" do
    forward("/stream", ImmAssetStream.Plug.Stream, assets: ${AppNameCamel}.AssetStream)
    forward("/verify", ImmAssetStream.Plug.Verify, assets: ${AppNameCamel}.AssetStream)
  end
`;

const inject_asset_stream = async (appData: AppData, webName: string = "web") => {
  const { UmbrellaDir, AppNameSnake } = appData,
    router = join(web_dir(appData, webName), `lib/${AppNameSnake}_web/router.ex`),
    config = join(UmbrellaDir, "config", "config.exs"),
    addAdapters = (found: string) => `${adapters(appData)}${found}`,
    addRoutes = (scope: string) => `${scope}${routes(appData)}`;

  return [
    edit_once(config, "AssetStream.Catalog", JSON_LIBRARY, addAdapters, CALLER),
    edit_once(router, "ImmAssetStream", API_SCOPE_WHOLE, addRoutes, CALLER),
    inject_after_settings(appData, { marker: "# Asset files", block: storage(appData) }, CALLER),
  ].flat();
};

export { inject_asset_stream };
