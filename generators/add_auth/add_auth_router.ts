/**
 * Writes the auth app's router with its auth, OAuth and passkey routes.
 *
 * @module generators/add_auth/add_auth_router
 * @example
 * ```ts
 * import { add_auth_router } from "@/generators/add_auth/add_auth_router";
 * add_auth_router(apiAppData);
 * ```
 */
import { join } from "../../utils/path";
import { generateFile } from "..";
import { mark, CommentType } from "@/utils/mark";
import { ApiAppData } from "../add_api";

const add_auth_router = async ({
  AppDir,
  AppNameSnake,
  AppNameCamel,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) => {
  const apiAppName = `${AppNameSnake}_${ApiNameSnake}`,
    dir = join(AppDir || "", `${apiAppName}/lib/${AppNameSnake}_${ApiNameSnake}`),
    filename = "router.ex",
    routerContent = `# ** IMMUTABLE  ROUTER b12c9b12-eb42-4f84-88b7-90bae1609733 **
defmodule ${ApiNameCamel}.Router do
  @moduledoc """
  Routes the auth app: setup, sign-in, registration, passwords, two-factor, passkeys, OAuth,
  settings and invitations, as JSON for the UI and as browser pages.

  ## Examples

      post("/users/log_in", UserSessionJSONController, :create)
      get("/oauth/:provider", OAuthController, :initiate)

  Passkey sign-up and sign-in keep their challenge in the session cookie between the two requests.

  The token route authenticates itself with the refresh cookie, so it works after a reload with no access token.
  """
  use ${ApiNameCamel}, :router

  import ${ApiNameCamel}.UserAuth

  pipeline :browser do
    plug :accepts, ["html"]
    plug :fetch_session
    plug :fetch_flash
    plug Plug.CSRFProtection
    plug :put_secure_browser_headers
    plug :fetch_current_user
  end

  scope "/", ${ApiNameCamel} do
    pipe_through :browser

    get("/nodes", StatusController, :index)
    get("/", PageController, :index)
    get("/admin", AdminController, :index)
  end

  import Ithibati.Web.Router

  pipeline :webauthn_ceremony do
    plug(:accepts, ["json"])
    plug(:fetch_session)
    plug(:fetch_current_user)
  end

  scope "/auth" do
    pipe_through(:webauthn_ceremony)
    ithibati_routes(handler: ${ApiNameCamel}.Passkeys, rp_name: "${AppNameCamel}")
    get("/setup", ${ApiNameCamel}.SetupJSONController, :show)
    post("/setup", ${ApiNameCamel}.SetupJSONController, :create)
  end

  pipeline :api do
    plug(:accepts, ["json"])
    plug(:fetch_session)
    plug(:fetch_current_user)
  end

  pipeline :api_authenticated do
    plug(:accepts, ["json"])
    plug(:fetch_session)
    plug(:fetch_current_user)
    plug(:require_authenticated_user_api)
  end

  scope "/api", ${ApiNameCamel} do
    pipe_through(:api)

    post("/users/log_in", UserSessionJSONController, :create)
    post("/users/register", UserRegistrationJSONController, :create)
    post("/users/log_in/two_factor", TwoFactorJSONController, :create)
    post("/users/log_in/two_factor/email", TwoFactorJSONController, :send_code)
    post("/users/log_in/two_factor/totp", TwoFactorJSONController, :new_totp)
    post("/users/reset_password", PasswordJSONController, :request_reset)
    put("/users/reset_password/:token", PasswordJSONController, :reset)
    post("/users/confirm/:token", UserConfirmationJSONController, :update)
    post("/oauth/signup/code", OAuthAccountJSONController, :signup_code)
    post("/oauth/signup", OAuthAccountJSONController, :signup)
    get("/oauth/providers", OAuthController, :providers)
    post("/oauth/token", SwaggerOAuthController, :token)
    delete("/users/log_out", UserSessionJSONController, :delete)
    post("/users/token", ApiTokenJSONController, :create)
    post("/users/locked/appeal", NoticeJSONController, :appeal_lock)
  end

  scope "/api", ${ApiNameCamel} do
    pipe_through(:api_authenticated)

    get("/users/settings", UserSettingsJSONController, :show)
    put("/users/settings", UserSettingsJSONController, :update)
    delete("/users/sessions", UserSessionJSONController, :delete_all)
    get("/users/passkeys", PasskeyJSONController, :index)
    get("/users/recovery_codes", RecoveryCodeJSONController, :show)
    post("/users/recovery_codes", RecoveryCodeJSONController, :create)
    put("/users/passkeys/:id", PasskeyJSONController, :update)
    delete("/users/passkeys/:id", PasskeyJSONController, :delete)
    put("/users/password", PasswordJSONController, :update)
    get("/users/security", SecurityJSONController, :show)
    put("/users/security", SecurityJSONController, :update)
    post("/users/security/totp", SecurityJSONController, :new_totp)
    put("/users/security/totp", SecurityJSONController, :enable_totp)
    delete("/users/security/totp", SecurityJSONController, :disable_totp)
    post("/users/security/email", SecurityJSONController, :send_email_code)
    put("/users/security/email", SecurityJSONController, :enable_email)
    delete("/users/security/email", SecurityJSONController, :disable_email)
    put("/accounts/:id/require_2fa", SecurityJSONController, :update_account)
    get("/accounts/:id/security", SecurityJSONController, :show_account_security)
    put("/accounts/:id/security", SecurityJSONController, :update_account_security)
    post("/users/email", AccountEmailJSONController, :create)
    put("/users/email", AccountEmailJSONController, :update)
    get("/users/oauth", OAuthAccountJSONController, :index)
    post("/users/oauth/link", OAuthAccountJSONController, :link)
    delete("/users/oauth/:id", OAuthAccountJSONController, :delete)
    get("/users/notices", NoticeJSONController, :index)
    post("/users/notices/:id/appeal", NoticeJSONController, :appeal)
    put("/users/notices/:id/dismiss", NoticeJSONController, :dismiss)
    get("/accounts", AccountJSONController, :index)
    post("/accounts", AccountJSONController, :create)
    put("/accounts/:id", AccountJSONController, :update)
    delete("/accounts/:id", AccountJSONController, :delete)
    put("/accounts/:id/parent", AccountJSONController, :move)
    put("/accounts/:id/owner", AccountJSONController, :transfer)
    get("/accounts/:id/members", AccountJSONController, :members)
    post("/accounts/:id/members", AccountJSONController, :add_member)
    delete("/accounts/:id/members/:user_id", AccountJSONController, :remove_member)
    post("/accounts/join", AccountInvitationJSONController, :join)
    get("/accounts/:id/invitations", AccountInvitationJSONController, :index)
    post("/accounts/:id/invitations", AccountInvitationJSONController, :create)
    delete("/accounts/:id/invitations/:invitation_id", AccountInvitationJSONController, :delete)
    get("/accounts/:id/admin_logs", AccountLogJSONController, :index)
    get("/accounts/:id/appeals", AccountLogJSONController, :appeals)
    put("/account_appeals/:id", AccountLogJSONController, :decide)
    get("/accounts/:id/access", AccountAccessController, :index)
    post("/accounts/:id/access", AccountAccessController, :create)
    patch("/account_access/:id", AccountAccessController, :update)
    delete("/account_access/:id", AccountAccessController, :delete)
    put("/account_access/:id/users/:user_id", AccountAccessController, :give)
    delete("/account_access/:id/users/:user_id", AccountAccessController, :take)
    post("/accounts/:id/access_groups", AccountAccessController, :create_group)
    put("/account_access_groups/:id", AccountAccessController, :update_group)
    delete("/account_access_groups/:id", AccountAccessController, :delete_group)
  end

  pipeline :invitations do
    plug(${ApiNameCamel}.Plugs.RequireAccess, ["invitations"])
  end

  scope "/api", ${ApiNameCamel} do
    pipe_through([:api_authenticated, :invitations])

    get("/invitations", InvitationJSONController, :index)
    post("/invitations", InvitationJSONController, :create)
    delete("/invitations/:id", InvitationJSONController, :delete)
  end

  import Phoenix.LiveDashboard.Router

  @dashboard [
    metrics: ${ApiNameCamel}.Telemetry,
    additional_pages: [admin: ${ApiNameCamel}.Admin.DashboardPage]
  ]

  if Application.compile_env(:${apiAppName}, :dev_routes) do
    scope "/dev" do
      pipe_through([:browser, ${ApiNameCamel}.Admin.OnMount])
      live_dashboard("/dashboard", [on_mount: [${ApiNameCamel}.Admin.OnMount]] ++ @dashboard)
    end
  else
    scope "/admin" do
      pipe_through([:browser, ${ApiNameCamel}.Admin.OnMount, ${ApiNameCamel}.Admin.Gate])

      live_dashboard(
        "/dashboard",
        [
          on_mount: [{${ApiNameCamel}.Admin.OnMount, :admins_only}],
          csp_nonce_assign_key: %{script: :csp_nonce}
        ] ++ @dashboard
      )
    end
  end

  scope "/", ${ApiNameCamel} do
    pipe_through [:browser, :redirect_if_user_is_authenticated]

    get "/users/register", UserRegistrationController, :new
    post "/users/register", UserRegistrationController, :create
    get "/users/log_in", UserSessionController, :new
    post "/users/log_in", UserSessionController, :create
    get "/users/reset_password", UserResetPasswordController, :new
    post "/users/reset_password", UserResetPasswordController, :create
    get "/users/reset_password/:token", UserResetPasswordController, :edit
    put "/users/reset_password/:token", UserResetPasswordController, :update
  end

  scope "/", ${ApiNameCamel} do
    pipe_through [:browser, :require_authenticated_user]

    get "/users/settings", UserSettingsController, :edit
    put "/users/settings", UserSettingsController, :update
    get "/users/settings/confirm_email/:token", UserSettingsController, :confirm_email
  end

  scope "/", ${ApiNameCamel} do
    pipe_through [:browser]

    delete "/users/log_out", UserSessionController, :delete
    get "/users/confirm", UserConfirmationController, :new
    post "/users/confirm", UserConfirmationController, :create
    get "/users/confirm/:token", UserConfirmationController, :edit
    post "/users/confirm/:token", UserConfirmationController, :update
  end

  scope "/", ${ApiNameCamel} do
    pipe_through(:browser)

    get("/oauth/authorize", SwaggerOAuthController, :authorize)
    get("/oauth/:provider", OAuthController, :initiate)
    get("/oauth/:provider/callback", OAuthController, :callback)
  end
end
# ** IMMUTABLE  ROUTER b12c9b12-eb42-4f84-88b7-90bae1609733 **
`,
    content = mark({ str: routerContent, type: "ROUTER" }, "EX" as CommentType);

  return generateFile({ dir, filename, content }, "add_auth_router");
};

export { add_auth_router };
