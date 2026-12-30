/**
 * Adds the auth system (accounts API and its UI pages) to the project; has_auth_system checks whether it already exists.
 *
 * @module composite/add_auth/index
 * @example
 * ```ts
 * import { add_auth, has_auth_system } from "@/composite/add_auth";
 * if (!has_auth_system(apiAppData)) await add_auth(apiAppData, { uiDirs: apiAppData.UiDirs });
 * ```
 */
import { add_auth_response_bodies } from "../../generators/add_auth/add_auth_response_bodies";
import { add_api } from "../add_api";
import { inject_packages_to_dep_manager } from "@/injectors/release";
import { ApiAppData } from "../../generators/add_api";
import {
  add_auth_accounts_context,
  add_auth_user_schema,
  add_auth_user_token,
  add_auth_user_notifier,
  add_auth_email_template,
  add_auth_email_change,
  add_auth_recovery,
  add_auth_oauth_accounts,
  add_auth_user_confirmation_controller,
  add_auth_user_registration_controller,
  add_auth_user_reset_password_controller,
  add_auth_user_session_controller,
  add_auth_user_settings_controller,
  add_auth_user_json,
  add_auth_api_token,
  add_auth_user_registration_json_controller,
  add_auth_user_confirmation_json_controller,
  add_auth_ui_url,
  add_auth_account_email_json_controller,
  add_auth_oauth_account_json_controller,
  add_auth_user_session_json_controller,
  add_auth_user_settings_json_controller,
  add_auth_changeset_json,
  add_auth_user_auth,
  add_auth_router,
  add_auth_migration,
  add_auth_oauth_tokens_migration,
  add_auth_oauth_states_migration,
  add_auth_accounts_migration,
  add_auth_access_control_migration,
  add_auth_oauth_state,
  add_auth_oauth_token,
  add_auth_oauth_controller,
  add_auth_oauth_adapter,
  add_auth_oauth_provider_behaviour,
  add_auth_oauth_providers,
  add_auth_oauth_buttons,
  add_auth_modal,
  add_auth_styles,
  add_auth_account_schema,
  add_auth_access_group,
  add_auth_access_tag,
  add_auth_account_access,
  add_auth_user_access,
  add_auth_group_tag,
  add_auth_user_menu,
  add_auth_login_modal,
  add_auth_register_modal,
  add_auth_index,
  add_auth_user_requests,
  add_auth_user_response,
  add_auth_user_state,
  add_auth_user_state_test,
  add_auth_user_refresh_test,
  add_auth_plug,
  add_auth_api_auth_plug,
  add_auth_passkey_handler,
  add_auth_invitation_schema,
  add_auth_passkey_json_controller,
  add_auth_recovery_code_json_controller,
  add_auth_invitation_json_controller,
  add_auth_setup_json_controller,
  add_auth_setup_code_task,
  add_auth_credo,
  add_auth_ithibati_helpers,
  add_auth_sessions_test,
  add_auth_ceremony_test,
  add_auth_passkey_management_test,
  add_auth_recovery_codes_test,
  add_auth_invitations_test,
  add_auth_operator_guard_test,
  add_auth_browser_test,
  add_auth_web_test_helper,
  add_auth_passkey_requests,
  add_auth_ithibati_types,
  add_auth_login_modal_test,
  add_auth_reset_password_modal,
  add_auth_account_modal_test,
  add_auth_account_modal,
  add_auth_authenticator_panel,
  add_auth_email_codes_panel,
  add_auth_invitations_panel,
  add_auth_overview_panel,
  add_auth_passkeys_panel,
  add_auth_password_panel,
  add_auth_recovery_codes_panel,
  add_auth_sessions_panel,
  add_auth_two_factor_panel,
  add_auth_account_styles,
  add_auth_panel,
  add_auth_forgot_password_form,
  add_auth_recover_account_form,
  add_auth_two_factor_form,
  add_auth_account_requests,
  add_auth_two_factor,
  add_auth_password_json_controller,
  add_auth_security_json_controller,
  add_auth_two_factor_json_controller,
  add_auth_account_security_test,
  add_auth_account_identity_test,
  add_auth_email_panel,
  add_auth_connected_accounts_panel,
  add_auth_oauth_signup_modal,
  add_auth_two_factor_migration,
  add_auth_session_rotations_migration,
  add_auth_admin_tag_migration,
  add_auth_session_rotation,
  add_auth_recovery_codes,
  add_auth_ithibati_migration,
  add_auth_invitations_migration,
  add_auth_invitation_account_migration,
  add_auth_account_member,
  add_auth_account_json_controller,
  add_auth_current_account_plug,
  add_auth_user_access_rebuild_migration,
  add_auth_account_members_migration,
  add_auth_account_access_groups_migration,
  add_auth_team_panel,
  add_auth_new_account_modal,
  add_auth_account_errors,
  add_auth_team_panel_test,
  add_auth_reload,
  add_auth_accounts_api_test,
  add_auth_accounts_tenancy_test,
  add_auth_tenancy_migrations_test,
  add_auth_access_scoping,
  add_auth_account_access_tests,
  add_auth_account_access_ui,
  add_auth_account_invitations,
  add_auth_account_invitations_ui,
  add_auth_account_security,
  add_auth_sign_in_lockout,
  add_auth_password_sign_in,
  add_auth_admin_dashboard,
  add_auth_admin_tabs,
  add_auth_admin_actions,
  add_auth_security_env,
  add_auth_utils,
} from "../../generators/add_auth";
import {
  add_auth_mix_dependency,
  add_auth_test_config,
  add_auth_config_root,
  add_auth_docker_config,
  add_auth_custom_compiler,
  add_auth_apps_auth,
  add_auth_keys,
  add_auth_email,
  add_auth_require_2fa,
  add_auth_security_runtime,
  add_auth_accounts_config,
  add_auth_ui_dependencies,
  add_auth_to_all_uis,
  has_auth_ui,
  ui_has_auth,
} from "../../injectors/add_auth";
import { existsSync } from "fs";
import { log } from "../../utils/logger";
import { timed } from "../../utils/profile";
import { join } from "../../utils/path";
import { add_db } from "../add_db";
import { sync_graphql_auth } from "@/injectors/add_graphql";
import { add_auth_swagger } from "../../generators/add_auth/add_auth_swagger";
import { inject_swagger_auth, swagger_update } from "../../injectors/add_auth/inject_swagger_auth";

/** The auth API app, its database and the backend and frontend auth modules */
const add_auth_modules = async (apiAppData: ApiAppData) => {
  const { AppNameSnake, ApiNameSnake } = apiAppData,
    _start = log(
      { level: 2, color: "BLUE" },
      `\nGenerating base API for ${AppNameSnake}_${ApiNameSnake}...`,
    ),
    base = await timed("base api", () => add_api(apiAppData, { movePackages: false })),
    authAppOnlyUserOfAuthDb = join(apiAppData.AppDir, `${AppNameSnake}_${ApiNameSnake}`),
    authDb = await timed("auth database (add_db)", () =>
      add_db(apiAppData, "auth", { usedBy: [authAppOnlyUserOfAuthDb], movePackages: false }),
    ),
    _modules = log({ level: 2, color: "BLUE" }, "\nAdding authentication modules..."),
    authGenerators = await timed("auth generators", () =>
      Promise.all([
        add_auth_accounts_context(apiAppData),
        add_auth_user_schema(apiAppData),
        add_auth_user_token(apiAppData),
        add_auth_user_notifier(apiAppData),
        add_auth_email_template(apiAppData),
        add_auth_email_change(apiAppData),
        add_auth_recovery(apiAppData),
        add_auth_oauth_accounts(apiAppData),
        add_auth_user_auth(apiAppData),
        add_auth_router(apiAppData),
        add_auth_user_confirmation_controller(apiAppData),
        add_auth_user_registration_controller(apiAppData),
        add_auth_user_reset_password_controller(apiAppData),
        add_auth_user_session_controller(apiAppData),
        add_auth_user_settings_controller(apiAppData),
        add_auth_user_json(apiAppData),
        add_auth_user_registration_json_controller(apiAppData),
        add_auth_user_confirmation_json_controller(apiAppData),
        add_auth_ui_url(apiAppData),
        add_auth_account_email_json_controller(apiAppData),
        add_auth_oauth_account_json_controller(apiAppData),
        add_auth_user_session_json_controller(apiAppData),
        add_auth_user_settings_json_controller(apiAppData),
        add_auth_changeset_json(apiAppData),
        add_auth_response_bodies(apiAppData),
        add_auth_oauth_controller(apiAppData),
        add_auth_oauth_adapter(apiAppData),
        add_auth_oauth_provider_behaviour(apiAppData),
        add_auth_oauth_providers(apiAppData),
        add_auth_oauth_state(apiAppData),
        add_auth_oauth_token(apiAppData),
        add_auth_account_schema(apiAppData),
        add_auth_access_group(apiAppData),
        add_auth_access_tag(apiAppData),
        add_auth_account_access(apiAppData),
        add_auth_user_access(apiAppData),
        add_auth_group_tag(apiAppData),
        add_auth_migration(apiAppData),
        add_auth_oauth_tokens_migration(apiAppData),
        add_auth_oauth_states_migration(apiAppData),
        add_auth_accounts_migration(apiAppData),
        add_auth_access_control_migration(apiAppData),
        add_auth_user_menu(apiAppData),
        add_auth_login_modal(apiAppData),
        add_auth_register_modal(apiAppData),
        add_auth_oauth_buttons(apiAppData),
        add_auth_modal(apiAppData),
        add_auth_styles(apiAppData),
        add_auth_index(apiAppData),
        add_auth_user_requests(apiAppData),
        add_auth_user_response(apiAppData),
        add_auth_user_state(apiAppData),
        add_auth_user_state_test(apiAppData),
        add_auth_user_refresh_test(apiAppData),
        add_auth_passkey_handler(apiAppData),
        add_auth_invitation_schema(apiAppData),
        add_auth_passkey_json_controller(apiAppData),
        add_auth_recovery_code_json_controller(apiAppData),
        add_auth_invitation_json_controller(apiAppData),
        add_auth_setup_json_controller(apiAppData),
        add_auth_setup_code_task(apiAppData),
        add_auth_credo(apiAppData),
        add_auth_ithibati_helpers(apiAppData),
        add_auth_sessions_test(apiAppData),
        add_auth_ceremony_test(apiAppData),
        add_auth_passkey_management_test(apiAppData),
        add_auth_recovery_codes_test(apiAppData),
        add_auth_invitations_test(apiAppData),
        add_auth_operator_guard_test(apiAppData),
        add_auth_browser_test(apiAppData),
        add_auth_web_test_helper(apiAppData),
        add_auth_passkey_requests(apiAppData),
        add_auth_ithibati_types(apiAppData),
        add_auth_recovery_codes(apiAppData),
        add_auth_ithibati_migration(apiAppData),
        add_auth_invitations_migration(apiAppData),
        add_auth_invitation_account_migration(apiAppData),
        add_auth_login_modal_test(apiAppData),
        add_auth_reset_password_modal(apiAppData),
        add_auth_account_modal_test(apiAppData),
        add_auth_account_modal(apiAppData),
        add_auth_authenticator_panel(apiAppData),
        add_auth_email_codes_panel(apiAppData),
        add_auth_invitations_panel(apiAppData),
        add_auth_overview_panel(apiAppData),
        add_auth_passkeys_panel(apiAppData),
        add_auth_password_panel(apiAppData),
        add_auth_recovery_codes_panel(apiAppData),
        add_auth_sessions_panel(apiAppData),
        add_auth_two_factor_panel(apiAppData),
        add_auth_account_styles(apiAppData),
        add_auth_panel(apiAppData),
        add_auth_forgot_password_form(apiAppData),
        add_auth_recover_account_form(apiAppData),
        add_auth_two_factor_form(apiAppData),
        add_auth_account_requests(apiAppData),
        add_auth_two_factor(apiAppData),
        add_auth_password_json_controller(apiAppData),
        add_auth_security_json_controller(apiAppData),
        add_auth_two_factor_json_controller(apiAppData),
        add_auth_account_security_test(apiAppData),
        add_auth_account_identity_test(apiAppData),
        add_auth_email_panel(apiAppData),
        add_auth_connected_accounts_panel(apiAppData),
        add_auth_oauth_signup_modal(apiAppData),
        add_auth_two_factor_migration(apiAppData),
        add_auth_session_rotations_migration(apiAppData),
        add_auth_admin_tag_migration(apiAppData),
        add_auth_session_rotation(apiAppData),
        add_auth_api_token(apiAppData),
        add_auth_swagger(apiAppData),
        add_auth_account_member(apiAppData),
        add_auth_account_json_controller(apiAppData),
        add_auth_current_account_plug(apiAppData),
        add_auth_user_access_rebuild_migration(apiAppData),
        add_auth_account_members_migration(apiAppData),
        add_auth_account_access_groups_migration(apiAppData),
        add_auth_team_panel(apiAppData),
        add_auth_new_account_modal(apiAppData),
        add_auth_account_errors(apiAppData),
        add_auth_team_panel_test(apiAppData),
        add_auth_reload(apiAppData),
        add_auth_accounts_api_test(apiAppData),
        add_auth_accounts_tenancy_test(apiAppData),
        add_auth_tenancy_migrations_test(apiAppData),
        add_auth_access_scoping(apiAppData),
        add_auth_account_access_tests(apiAppData),
        add_auth_account_access_ui(apiAppData),
        add_auth_account_invitations(apiAppData),
        add_auth_account_invitations_ui(apiAppData),
        add_auth_account_security(apiAppData),
        add_auth_sign_in_lockout(apiAppData),
        add_auth_password_sign_in(apiAppData),
        add_auth_admin_dashboard(apiAppData),
        add_auth_admin_tabs(apiAppData),
        add_auth_admin_actions(apiAppData),
        add_auth_security_env(apiAppData),
        add_auth_utils(apiAppData),
      ]),
    );

  return [...base, ...authDb, ...authGenerators.flat()];
};

/** Auth deps and config, email, the access plug, API tokens and packages */
const add_auth_config = async (apiAppData: ApiAppData) => {
  const _start = log(
      { level: 2, color: "BLUE" },
      "\nApplying authentication configuration updates...",
    ),
    uiDepsBeforeFormattingConfigInjectors = await timed("auth ui deps install", () =>
      add_auth_ui_dependencies(apiAppData),
    ),
    mixDependency = await timed("auth mix deps install", () => add_auth_mix_dependency(apiAppData)),
    authInjectors = await timed("auth config injectors", () =>
      Promise.all([
        uiDepsBeforeFormattingConfigInjectors,
        mixDependency,
        add_auth_test_config(apiAppData),
        add_auth_config_root(apiAppData),
        add_auth_docker_config(apiAppData),
        add_auth_custom_compiler(apiAppData),
        add_auth_keys(apiAppData),
      ]),
    ),
    _email = log({ level: 2, color: "BLUE" }, "\nAdding email (Swoosh, Mailpit in dev)..."),
    email = await timed("auth email", () => add_auth_email(apiAppData)),
    require2fa = await timed("auth require_2fa config", () => add_auth_require_2fa(apiAppData)),
    accounts = await timed("auth accounts config", () => add_auth_accounts_config(apiAppData)),
    securityRuntime = await timed("auth security runtime config", () =>
      add_auth_security_runtime(apiAppData),
    ),
    _plug = log({ level: 2, color: "BLUE" }, "\nAdding access control plug..."),
    authPlug = await timed("auth plug", () => add_auth_plug(apiAppData)),
    _tokens = log(
      { level: 2, color: "BLUE" },
      "\nRequiring auth tokens for the web API and sockets...",
    ),
    webApiAuth = await timed("web api auth", async () =>
      [await add_auth_api_auth_plug(apiAppData), await add_auth_apps_auth(apiAppData)].flat(3),
    ),
    _applied = log({ level: 2, color: "GREEN" }, "\nAuth enhancements applied successfully."),
    authPackagesToDepManager = await timed("auth packages", () =>
      inject_packages_to_dep_manager(apiAppData),
    ),
    _swagger = log({ level: 2, color: "BLUE" }, "\nAdding sign in to Swagger UI..."),
    swaggerAuth = await timed("swagger auth", () => inject_swagger_auth(apiAppData)),
    _swaggerSpec = await timed("swagger update", () => swagger_update(apiAppData));

  return [
    ...authInjectors.flat(),
    ...email.flat(2),
    ...require2fa.flat(),
    ...accounts.flat(),
    ...[securityRuntime].flat(),
    ...authPlug,
    ...webApiAuth,
    ...authPackagesToDepManager,
    ...[swaggerAuth].flat(),
  ];
};

/** The shared auth system: auth API app, its database, backend modules and the shared TypeScript lib */
const add_auth_system = async (apiAppData: ApiAppData) => {
  const modules = await add_auth_modules(apiAppData),
    config = await add_auth_config(apiAppData),
    graphql = await sync_graphql_auth(apiAppData);

  return [...modules, ...config, ...graphql];
};

/** The auth app and the shared UserMenu exist only once add_auth has run */
const has_auth_system = (apiAppData: ApiAppData) =>
  existsSync(join(apiAppData.AppDir, `${apiAppData.AppNameSnake}_${apiAppData.ApiNameSnake}`)) &&
  has_auth_ui(apiAppData);

/** UIs already signed in are left alone with a warning */
const uis_without_auth = (uiDirs: string[]) =>
  uiDirs.filter(
    (uiDir) =>
      !ui_has_auth(uiDir) ||
      (log(
        { level: 1, color: "YELLOW" },
        `\nWarning: ${uiDir} already has auth; leaving it unchanged.`,
      ),
      false),
  );

/** Idempotent: generates the auth system once, then wires sign in into the given UIs (default: every UI and mobile app) that lack it */
const add_auth = async (
  apiAppData: ApiAppData,
  { uiDirs = [...apiAppData.UiDirs, ...apiAppData.MobileDirs] }: { uiDirs?: string[] } = {},
) => {
  const exists = has_auth_system(apiAppData),
    _skipped =
      exists &&
      log(
        { level: 1, color: "YELLOW" },
        "\nAuth system already generated; skipping shared frontend and backend code.",
      ),
    system = exists ? [] : await add_auth_system(apiAppData),
    targets = uis_without_auth(uiDirs),
    _adding =
      targets.length &&
      log({ level: 2, color: "BLUE" }, `\nAdding sign in to ${targets.length} UI(s)...`),
    uiWiring = await timed("auth ui wiring", () =>
      add_auth_to_all_uis(apiAppData, { uiDirs: targets }),
    );

  return [...system, ...uiWiring];
};

export { add_auth, has_auth_system };
