/**
 * Adds a Phoenix API app to the umbrella: runs the add_api generators and injects it into the umbrella mix and config files.
 *
 * @module composite/add_api/index
 * @example
 * ```ts
 * import { add_api } from "@/composite/add_api";
 * await add_api(apiAppData, { movePackages: true });
 * ```
 */
import { existsSync } from "fs";
import { add_auth_app_auth } from "../../injectors/add_auth/add_auth_app_auth";
import {
  add_api_endpoint,
  add_api_router,
  add_api_application,
  add_api_telemetry,
  add_api_gettext,
  add_api_web_module,
  add_api_mix_exs,
  add_api_user_socket,
  add_api_readme,
  add_api_error_json,
  add_api_fallback_controller,
  add_api_page_controller,
  add_api_status_controller,
  add_api_conn_case,
  add_api_test_helper,
  add_api_error_json_test,
  ApiAppData,
} from "../../generators/add_api";
import {
  inject_api_to_umbrella_mix,
  inject_api_to_config,
  inject_api_to_dev_config,
  inject_api_to_runtime_config,
  inject_api_to_prod_config,
} from "../../injectors/add_api";
import { gen_gitignore_api } from "../../generators/init_configs/gen_gitignore_phoenix";
import {
  inject_component_to_config,
  inject_packages_to_dep_manager,
} from "../../injectors/release";
import { sync_docker } from "@/composite/init_docker";
import { gen_api_spec, apiSwagger } from "@/generators/init_phoenix/gen_swagger";
import { inject_swagger_route } from "@/injectors/init_phoenix/inject_swagger_route";
import { inject_api_auth_scheme } from "@/injectors/add_auth/inject_swagger_auth";
import { has_auth_app } from "@/utils/auth_app";
import { AUTH_API } from "@/generators/add_payments/payments_app_data";
import { log } from "../../utils/logger";
import { timed } from "../../utils/profile";

const generateApi = (apiAppData: ApiAppData) => {
  const { AppNameSnake, ApiNameSnake } = apiAppData;
  log({ level: 2, color: "BLUE" }, `\nGenerating Web API: ${AppNameSnake}_${ApiNameSnake}...`);

  return timed("api generators", () =>
    Promise.all([
      add_api_mix_exs(apiAppData),
      add_api_web_module(apiAppData),
      add_api_endpoint(apiAppData),
      add_api_router(apiAppData),
      add_api_application(apiAppData),
      add_api_telemetry(apiAppData),
      add_api_gettext(apiAppData),
      add_api_user_socket(apiAppData),
      add_api_error_json(apiAppData),
      add_api_fallback_controller(apiAppData),
      add_api_page_controller(apiAppData),
      add_api_status_controller(apiAppData),
      add_api_conn_case(apiAppData),
      add_api_test_helper(apiAppData),
      add_api_error_json_test(apiAppData),
      add_api_readme(apiAppData),
      gen_gitignore_api(apiAppData),
    ]),
  );
};

const injectApi = (apiAppData: ApiAppData) => {
  log({ level: 2, color: "BLUE" }, "\nInjecting API into umbrella configuration...");

  return timed("api injectors", () =>
    Promise.all([
      inject_api_to_umbrella_mix(apiAppData),
      inject_api_to_config(apiAppData),
      inject_api_to_dev_config(apiAppData),
      inject_api_to_runtime_config(apiAppData),
      inject_api_to_prod_config(apiAppData),
    ]),
  );
};

/** Signing in through auth, once there is an auth app; the auth app gets its own from add_auth */
const signs_in = (apiAppData: ApiAppData) =>
  has_auth_app(apiAppData) && apiAppData.ApiNameSnake !== AUTH_API.ApiNameSnake;

/** Its ApiSpec, and Swagger's routes in its router (add_auth adds them again to its own router) */
const addSwagger = async (apiAppData: ApiAppData) => {
  const swaggerApp = apiSwagger(apiAppData, apiAppData);
  return [
    await gen_api_spec(apiAppData, swaggerApp),
    signs_in(apiAppData) ? await inject_api_auth_scheme(apiAppData, swaggerApp) : [],
    await inject_swagger_route(apiAppData, swaggerApp),
  ];
};

/** movePackages: false when the caller adds packages to the new app itself and moves them after (add_auth) */
const add_api = async (
  apiAppData: ApiAppData,
  { movePackages = true }: { movePackages?: boolean } = {},
) => {
  const { AppNameSnake, ApiNameSnake, UmbrellaDir: _UmbrellaDir } = apiAppData,
    generators = await generateApi(apiAppData),
    injectors = await injectApi(apiAppData),
    swagger = await addSwagger(apiAppData),
    joinExistingAuthApp = existsSync(apiAppData.AuthAppDir)
      ? add_auth_app_auth(apiAppData, ApiNameSnake)
      : [],
    releaseAfterApiConfigWritesConfigExs = [
      await inject_component_to_config(apiAppData, {
        name: ApiNameSnake,
        app: `${AppNameSnake}_${ApiNameSnake}`,
      }),
      ...(movePackages ? [await inject_packages_to_dep_manager(apiAppData)] : []),
      await sync_docker(apiAppData),
    ];

  log(
    { level: 2, color: "GREEN" },
    `\nWeb API ${AppNameSnake}_${ApiNameSnake} generated successfully!`,
  );

  return [
    ...generators,
    ...injectors,
    ...swagger,
    ...joinExistingAuthApp.flat(),
    ...releaseAfterApiConfigWritesConfigExs,
  ].flat();
};

export { add_api };
