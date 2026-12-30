/**
 * Scaffolds the Phoenix umbrella project and sets up its apps.
 *
 * @module composite/init_phoenix/init_phoenix_umbrella_app
 * @example
 * ```ts
 * import { init_phoenix_umbrella_app } from "@/composite/init_phoenix/init_phoenix_umbrella_app";
 * await init_phoenix_umbrella_app(appData, "ui", "web");
 * ```
 */
import { gen_dev_config_env } from "../../generators/init_configs/gen_devcfgenv";
import { gen_docker_config_env } from "../../generators/init_configs/gen_dockercfgenv";
import { gen_asset_stream } from "../../generators/init_phoenix/gen_asset_stream";
import { gen_cluster_monitor } from "../../generators/init_phoenix/gen_cluster_monitor";
import { gen_cluster_test_script } from "../../generators/init_phoenix/gen_cluster_test_script";
import { gen_infisical } from "../../generators/init_phoenix/gen_infisical";
import { gen_settings } from "@/generators/init_phoenix/gen_settings";
import { gen_fallback_controller } from "../../generators/init_phoenix/gen_fallback_controller";
import { gen_os_adapter } from "../../generators/init_phoenix/gen_os_adapter";
import { gen_id_validation_plug } from "../../generators/init_phoenix/gen_id_validation_plug";
import { gen_status_controller } from "../../generators/init_phoenix/gen_status_controller";
import { gen_user_socket } from "../../generators/init_phoenix/gen_user_socket";
import { gen_phx_utils } from "../../generators/init_phoenix/phx_utils";
import { inject_asset_stream } from "../../injectors/init_phoenix/inject_asset_stream";
import { inject_app_declarations } from "../../injectors/init_phoenix/inject_app_declarations";
import { inject_cluster_deps } from "../../injectors/init_phoenix/inject_cluster_deps";
import { inject_cluster_to_application } from "../../injectors/init_phoenix/inject_cluster_to_application";
import { inject_deps_get_aliases_to_mix_exs } from "../../injectors/init_phoenix/inject_deps_get_aliases_to_mix_exs";
import { inject_dev_config } from "../../injectors/init_phoenix/inject_dev_config";
import { inject_dynamic_port_config } from "../../injectors/init_phoenix/inject_dynamic_port_config";
import { inject_env_config_folders } from "../../injectors/init_phoenix/inject_env_config_folders";
import { inject_runtime_settings } from "@/injectors/init_phoenix/inject_runtime_settings";
import { inject_runtime_client_ip } from "@/injectors/init_phoenix/inject_runtime_client_ip";
import { inject_runtime_cors } from "../../injectors/init_phoenix/inject_runtime_cors";
import { inject_lib_source_paths } from "../../injectors/init_phoenix/inject_lib_source_paths";
import { inject_phx_moduledocs } from "../../injectors/init_phoenix/inject_phx_moduledocs";
import { inject_phoenix_deps } from "../../injectors/init_phoenix/inject_phoenix_deps";
import { inject_socket_to_endpoint } from "../../injectors/init_phoenix/inject_socket_to_endpoint";
import { inject_status_route } from "../../injectors/init_phoenix/inject_status_route";
import { inject_swagger_route } from "../../injectors/init_phoenix/inject_swagger_route";
import {
  inject_swagger_config,
  inject_swagger_alias,
} from "../../injectors/init_phoenix/inject_swagger_config";
import { gen_swagger, gen_api_spec, webSwagger } from "../../generators/init_phoenix/gen_swagger";
import { inject_test_helper_exclusions } from "../../injectors/init_phoenix/inject_test_helper_exclusions";
import { inject_test_config } from "../../injectors/init_phoenix/inject_test_config";
import { inject_web_endpoint } from "../../injectors/init_phoenix/inject_web_endpoint";
import { inject_security_headers_config } from "../../injectors/init_phoenix/inject_security_headers_config";
import { gen_client_ip_env } from "@/generators/init_phoenix/gen_client_ip_env";
import { gen_env_utils } from "@/generators/init_phoenix/gen_env_utils";
import { gen_client_ip_plug } from "@/generators/init_phoenix/gen_client_ip_plug";
import { gen_security_headers_plug } from "../../generators/init_phoenix/gen_security_headers_plug";
import { inject_web_prod_config } from "../../injectors/init_phoenix/inject_web_prod_config";
import { mark_router } from "../../injectors/init_phoenix/mark_router";
import { AppData } from "../../readers/get_app_data";
import { execute as exec } from "../../runners";
import { log } from "../../utils/logger";
import { autoYes } from "../../utils/os_adapter";
import { join } from "../../utils/path";
import { configure_phoenix_to_format_react } from "./configure_phoenix_to_format_react";
import { configure_phoenix_to_serve_react } from "./configure_phoenix_to_serve_react";

/** No database here: init adds the main one with add_db, like any other database */
const scaffold_phoenix_umbrella = async ({ AppNameSnake, UmbrellaDir }: AppData) => {
  log({ level: 2, color: "BLUE" }, "\nGenerating Phoenix project...");
  return exec(
    {
      command: autoYes(
        `mix phx.new ${AppNameSnake} --no-live --no-html --no-assets --no-mailer --binary-id --umbrella --no-ecto --no-install`,
      ),
      dir: join(UmbrellaDir, ".."),
    },
    "init_phoenix_umbrella_app",
  );
};

/** scaffold: false when phx.new already ran, e.g. in parallel with the UI scaffold */
const init_phoenix_umbrella_app = async (
  appdata: AppData,
  uiName: string = "ui",
  webName: string = "web",
  { scaffold = true }: { scaffold?: boolean } = {},
) => {
  const init = scaffold ? await scaffold_phoenix_umbrella(appdata) : null,
    envConfigs = await inject_env_config_folders(appdata),
    runtimeSettings = await inject_runtime_settings(appdata),
    runtimeCors = await inject_runtime_cors(appdata),
    clientIp = await inject_runtime_client_ip(appdata),
    securityHeaders = await inject_security_headers_config(appdata),
    declarations = await inject_app_declarations(appdata),
    tasks = await Promise.all([
      inject_phoenix_deps(appdata, webName),
      inject_cluster_deps(appdata),
      inject_web_endpoint(appdata, webName),
      inject_web_prod_config(appdata),
      inject_dev_config(appdata),
      inject_test_config(appdata),
      gen_phx_utils(appdata),
      gen_os_adapter(appdata),
      gen_swagger(appdata),
      gen_asset_stream(appdata),
      gen_api_spec(appdata, webSwagger(appdata, webName)),
      gen_id_validation_plug(appdata),
      gen_env_utils(appdata),
      gen_client_ip_env(appdata),
      gen_client_ip_plug(appdata),
      gen_security_headers_plug(appdata),
      gen_fallback_controller(appdata, webName),
      gen_status_controller(appdata, webName),
      gen_cluster_monitor(appdata),
      gen_settings(appdata),
      gen_infisical(appdata),
      gen_cluster_test_script(appdata),
      mark_router(appdata, webName),
      gen_docker_config_env(appdata),
      gen_dev_config_env(appdata),
    ]),
    configure = await configure_phoenix_to_serve_react(appdata, uiName, webName),
    format = await configure_phoenix_to_format_react(appdata, uiName),
    depsget = await inject_deps_get_aliases_to_mix_exs(appdata, uiName),
    user_socket = await gen_user_socket(appdata, webName),
    socket = await inject_socket_to_endpoint(appdata, webName),
    cluster_application = await inject_cluster_to_application(appdata),
    status_route = await inject_status_route(appdata, webName),
    test_helper_exclusions = await inject_test_helper_exclusions(appdata),
    dynamic_port = await inject_dynamic_port_config(appdata),
    lib_source_paths = await inject_lib_source_paths(appdata),
    moduledocs = await inject_phx_moduledocs(appdata),
    swagger_route = await inject_swagger_route(appdata, webSwagger(appdata, webName)),
    swagger_config = await inject_swagger_config(appdata),
    swagger_alias = await inject_swagger_alias(appdata),
    asset_stream = await inject_asset_stream(appdata, webName);

  return [
    init,
    envConfigs,
    runtimeSettings,
    runtimeCors,
    clientIp,
    securityHeaders,
    declarations,
    tasks,
    configure,
    format,
    depsget,
    socket,
    user_socket,
    cluster_application,
    status_route,
    test_helper_exclusions,
    dynamic_port,
    lib_source_paths,
    moduledocs,
    swagger_route,
    swagger_config,
    swagger_alias,
    asset_stream,
  ].flat();
};

export { init_phoenix_umbrella_app, scaffold_phoenix_umbrella };
