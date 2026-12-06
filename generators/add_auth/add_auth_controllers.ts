/**
 * Writes the auth JSON controllers: confirmation, registration, reset password, session and settings, plus the user JSON view.
 *
 * @module generators/add_auth/add_auth_controllers
 * @example
 * ```ts
 * import { add_auth_user_session_controller } from "@/generators/add_auth/add_auth_controllers";
 * add_auth_user_session_controller(apiAppData);
 * ```
 */
import { join } from "../../utils/path";
import { generateFile } from "..";
import { ApiAppData } from "../add_api";

const buildControllersDir = (AuthLibDir: string) => join(AuthLibDir, "controllers");

const add_auth_user_confirmation_controller = async ({ AuthLibDir, ApiNameCamel }: ApiAppData) => {
  const dir = buildControllersDir(AuthLibDir),
    filename = "user_confirmation_controller.ex",
    content = `defmodule ${ApiNameCamel}.UserConfirmationController do
  @moduledoc """
  Browser pages for confirming an account and resending the confirmation email.

  ## Examples

      get("/users/confirm", UserConfirmationController, :new)
      get("/users/confirm/:token", UserConfirmationController, :edit)
  """
  use ${ApiNameCamel}, :controller

  alias ${ApiNameCamel}.Accounts

  def new(conn, _params) do
    render(conn, :new)
  end

  def create(conn, %{"user" => %{"email" => email}}) do
    if user = Accounts.get_user_by_email(email) do
      Accounts.deliver_user_confirmation_instructions(
        user,
        &url(~p"/users/confirm/#{&1}")
      )
    end

    conn
    |> put_flash(
      :info,
      "If your email is in our system and it has not been confirmed yet, " <>
        "you will receive an email with instructions shortly."
    )
    |> redirect(to: ~p"/")
  end

  def edit(conn, %{"token" => token}) do
    render(conn, :edit, token: token)
  end

  # Do not log in the user after confirmation to avoid a
  # leaked token giving the user access to the account.
  def update(conn, %{"token" => token}) do
    case Accounts.confirm_user(token) do
      {:ok, _} ->
        conn
        |> put_flash(:info, "User confirmed successfully.")
        |> redirect(to: ~p"/")

      :error ->
        # If there is a current user and the account was already confirmed,
        # then odds are that the confirmation link was already visited, either
        # by some automation or by the user themselves, so we redirect without
        # a warning message.
        case conn.assigns do
          %{current_user: %{confirmed_at: confirmed_at}} when not is_nil(confirmed_at) ->
            redirect(conn, to: ~p"/")

          %{} ->
            conn
            |> put_flash(:error, "User confirmation link is invalid or it has expired.")
            |> redirect(to: ~p"/")
        end
    end
  end
end`;

  return generateFile({ dir, filename, content }, "add_auth_user_confirmation_controller");
};

const add_auth_user_registration_controller = async ({ AuthLibDir, ApiNameCamel }: ApiAppData) => {
  const dir = buildControllersDir(AuthLibDir),
    filename = "user_registration_controller.ex",
    content = `defmodule ${ApiNameCamel}.UserRegistrationController do
  @moduledoc """
  Browser pages for registering a user.

  ## Examples

      get("/users/register", UserRegistrationController, :new)
      post("/users/register", UserRegistrationController, :create)
  """
  use ${ApiNameCamel}, :controller

  alias ${ApiNameCamel}.Accounts
  alias ${ApiNameCamel}.Accounts.User
  alias ${ApiNameCamel}.UserAuth

  def new(conn, _params) do
    changeset = Accounts.change_user_registration(%User{})
    render(conn, :new, changeset: changeset)
  end

  def create(conn, %{"user" => user_params}) do
    case Accounts.register_user(user_params) do
      {:ok, user} ->
        {:ok, _} =
          Accounts.deliver_user_confirmation_instructions(
            user,
            &url(~p"/users/confirm/#{&1}")
          )

        conn
        |> put_flash(:info, "User created successfully.")
        |> UserAuth.log_in_user(user)

      {:error, %Ecto.Changeset{} = changeset} ->
        render(conn, :new, changeset: changeset)
    end
  end
end`;

  return generateFile({ dir, filename, content }, "add_auth_user_registration_controller");
};

const add_auth_user_reset_password_controller = async ({
  AuthLibDir,
  ApiNameCamel,
}: ApiAppData) => {
  const dir = buildControllersDir(AuthLibDir),
    filename = "user_reset_password_controller.ex",
    content = `defmodule ${ApiNameCamel}.UserResetPasswordController do
  @moduledoc """
  Browser pages for requesting a password reset and setting the new password.

  ## Examples

      get("/users/reset_password", UserResetPasswordController, :new)
      put("/users/reset_password/:token", UserResetPasswordController, :update)
  """
  use ${ApiNameCamel}, :controller

  alias ${ApiNameCamel}.Accounts

  plug :get_user_by_reset_password_token when action in [:edit, :update]

  def new(conn, _params) do
    render(conn, :new)
  end

  def create(conn, %{"user" => %{"email" => email}}) do
    if user = Accounts.get_user_by_email(email) do
      Accounts.deliver_user_reset_password_instructions(
        user,
        &url(~p"/users/reset_password/#{&1}")
      )
    end

    conn
    |> put_flash(
      :info,
      "If your email is in our system, you will receive instructions to reset your password shortly."
    )
    |> redirect(to: ~p"/")
  end

  def edit(conn, _params) do
    render(conn, :edit, changeset: Accounts.change_user_password(conn.assigns.user))
  end

  # Do not log in the user after reset password to avoid a
  # leaked token giving the user access to the account.
  def update(conn, %{"user" => user_params}) do
    case Accounts.reset_user_password(conn.assigns.user, user_params) do
      {:ok, _} ->
        conn
        |> put_flash(:info, "Password reset successfully.")
        |> redirect(to: ~p"/users/log_in")

      {:error, changeset} ->
        render(conn, :edit, changeset: changeset)
    end
  end

  defp get_user_by_reset_password_token(conn, _opts) do
    %{"token" => token} = conn.params

    if user = Accounts.get_user_by_reset_password_token(token) do
      conn |> assign(:user, user) |> assign(:token, token)
    else
      conn
      |> put_flash(:error, "Reset password link is invalid or it has expired.")
      |> redirect(to: ~p"/")
      |> halt()
    end
  end
end`;

  return generateFile({ dir, filename, content }, "add_auth_user_reset_password_controller");
};

const add_auth_user_session_controller = async ({ AuthLibDir, ApiNameCamel }: ApiAppData) => {
  const dir = buildControllersDir(AuthLibDir),
    filename = "user_session_controller.ex",
    content = `defmodule ${ApiNameCamel}.UserSessionController do
  @moduledoc """
  Browser pages for signing in and out.

  ## Examples

      get("/users/log_in", UserSessionController, :new)
      delete("/users/log_out", UserSessionController, :delete)
  """
  use ${ApiNameCamel}, :controller

  alias ${ApiNameCamel}.Accounts
  alias ${ApiNameCamel}.UserAuth

  def new(conn, _params) do
    render(conn, :new, error_message: nil)
  end

  def create(conn, %{"user" => user_params}) do
    %{"email" => email, "password" => password} = user_params

    if user = Accounts.get_user_by_email_and_password(email, password) do
      conn
      |> put_flash(:info, "Welcome back!")
      |> UserAuth.log_in_user(user, user_params)
    else
      # In order to prevent user enumeration attacks, don't disclose whether the email is registered.
      render(conn, :new, error_message: "Invalid email or password")
    end
  end

  def delete(conn, _params) do
    conn
    |> put_flash(:info, "Logged out successfully.")
    |> UserAuth.log_out_user()
  end
end`;

  return generateFile({ dir, filename, content }, "add_auth_user_session_controller");
};

const add_auth_user_settings_controller = async ({ AuthLibDir, ApiNameCamel }: ApiAppData) => {
  const dir = buildControllersDir(AuthLibDir),
    filename = "user_settings_controller.ex",
    content = `defmodule ${ApiNameCamel}.UserSettingsController do
  @moduledoc """
  Browser pages for a user's settings and the email change confirmation link.

  ## Examples

      get("/users/settings", UserSettingsController, :edit)
      get("/users/settings/confirm_email/:token", UserSettingsController, :confirm_email)
  """
  use ${ApiNameCamel}, :controller

  alias ${ApiNameCamel}.Accounts
  alias ${ApiNameCamel}.UserAuth

  plug :assign_email_and_password_changesets

  def edit(conn, _params) do
    render(conn, :edit)
  end

  def update(conn, %{"action" => "update_email"} = params) do
    %{"current_password" => password, "user" => user_params} = params
    user = conn.assigns.current_user

    case Accounts.apply_user_email(user, password, user_params) do
      {:ok, applied_user} ->
        Accounts.deliver_user_update_email_instructions(
          applied_user,
          user.email,
          &url(~p"/users/settings/confirm_email/#{&1}")
        )

        conn
        |> put_flash(
          :info,
          "A link to confirm your email change has been sent to the new address."
        )
        |> redirect(to: ~p"/users/settings")

      {:error, changeset} ->
        render(conn, :edit, email_changeset: changeset)
    end
  end

  def update(conn, %{"action" => "update_password"} = params) do
    %{"current_password" => password, "user" => user_params} = params
    user = conn.assigns.current_user

    case Accounts.update_user_password(user, password, user_params) do
      {:ok, user} ->
        conn
        |> put_flash(:info, "Password updated successfully.")
        |> put_session(:user_return_to, ~p"/users/settings")
        |> UserAuth.log_in_user(user)

      {:error, changeset} ->
        render(conn, :edit, password_changeset: changeset)
    end
  end

  def confirm_email(conn, %{"token" => token}) do
    case Accounts.update_user_email(conn.assigns.current_user, token) do
      :ok ->
        conn
        |> put_flash(:info, "Email changed successfully.")
        |> redirect(to: ~p"/users/settings")

      :error ->
        conn
        |> put_flash(:error, "Email change link is invalid or it has expired.")
        |> redirect(to: ~p"/users/settings")
    end
  end

  defp assign_email_and_password_changesets(conn, _opts) do
    user = conn.assigns.current_user

    conn
    |> assign(:email_changeset, Accounts.change_user_email(user))
    |> assign(:password_changeset, Accounts.change_user_password(user))
  end
end`;

  return generateFile({ dir, filename, content }, "add_auth_user_settings_controller");
};

const add_auth_user_json = async ({ AuthLibDir, ApiNameCamel }: ApiAppData) => {
  const dir = buildControllersDir(AuthLibDir),
    filename = "user_json.ex",
    content = `defmodule ${ApiNameCamel}.UserJSON do
  @moduledoc """
  Renders a user as JSON for the UI.

  ## Examples

      ${ApiNameCamel}.UserJSON.show(%{user: user})
      # => %{data: %{id: ..., email: "ada@example.com", ...}}
  """
  @doc """
  Renders a user or list of users.
  """
  def show(%{user: user, token: token}) when not is_nil(token) do
    # token is the session (refresh) token; access_token is a short-lived PASETO for API nodes
    Map.merge(%{data: transform(user), token: token}, ${ApiNameCamel}.Accounts.ApiToken.grant_encoded(token))
  end

  def show(%{user: user}) do
    %{data: transform(user)}
  end

  def show(%{users: users}) when is_list(users) do
    %{data: transform(users), count: length(users)}
  end

  def show(%{count: c}), do: %{success_count: c, fail_count: 0}

  defp transform(users) when is_list(users), do: Enum.map(users, &transform/1)

  defp transform(user) when is_map(user) do
    accounts = Map.get(user, :accounts)
    access_tags = Map.get(user, :access_tags) || []

    %{
      id: Map.get(user, :id),
      email: Map.get(user, :email),
      confirmed_at: Map.get(user, :confirmed_at),
      access_tags: access_tags,
      accounts: transform_accounts(accounts),
      inserted_at: Map.get(user, :inserted_at),
      updated_at: Map.get(user, :updated_at)
    }
  end

  defp transform_accounts(%Ecto.Association.NotLoaded{}), do: []
  defp transform_accounts(nil), do: []
  defp transform_accounts(accounts) when is_list(accounts), do: Enum.map(accounts, &transform_account/1)
  defp transform_accounts(_), do: []

  defp transform_account(account) when is_map(account) do
    %{
      id: Map.get(account, :id),
      name: Map.get(account, :name),
      parent_account_id: Map.get(account, :parent_account_id),
      owner_id: Map.get(account, :owner_id),
      inserted_at: Map.get(account, :inserted_at),
      updated_at: Map.get(account, :updated_at)
    }
  end

  defp transform_account(_), do: nil
end`;

  return generateFile({ dir, filename, content }, "add_auth_user_json");
};

// Email links open the UI (?reset=, ?confirm=, ?invite=) on an origin CORS allows
const add_auth_ui_url = async ({ AuthLibDir, AppNameSnake, ApiNameCamel }: ApiAppData) =>
  generateFile(
    {
      dir: AuthLibDir,
      filename: "ui_url.ex",
      content: `defmodule ${ApiNameCamel}.UIUrl do
  @moduledoc """
  Links in auth emails open the UI, not the auth app: \`?reset=\`, \`?confirm=\` and
  \`?invite=\`. The UI runs on one of the origins CORS already allows, so the request's
  origin is used when it is one of them.

  ## Examples

      ${ApiNameCamel}.UIUrl.link(conn, "reset", token)
      # => "http://localhost:5173/?reset=<token>"
  """
  import Plug.Conn, only: [get_req_header: 2]

  def link(conn, param, token), do: "#{origin(conn)}/?#{param}=#{token}"

  def origin(conn) do
    allowed = Application.get_env(:${AppNameSnake}, CORSPlug)[:origin] || []
    origin = conn |> get_req_header("origin") |> List.first()
    if origin in allowed, do: origin, else: List.first(allowed) || ${ApiNameCamel}.Endpoint.url()
  end
end
`,
    },
    "add_auth_ui_url",
  );

// Confirms an account from the ?confirm=<token> link
const add_auth_user_confirmation_json_controller = async ({
  AuthLibDir,
  ApiNameCamel,
}: ApiAppData) =>
  generateFile(
    {
      dir: buildControllersDir(AuthLibDir),
      filename: "user_confirmation_json_controller.ex",
      content: `defmodule ${ApiNameCamel}.UserConfirmationJSONController do
  @moduledoc """
  Confirms an account from the ?confirm=<token> link in the confirmation email.

  ## Examples

      post("/users/confirm/:token", UserConfirmationJSONController, :update)
  """
  use ${ApiNameCamel}, :controller

  alias ${ApiNameCamel}.Accounts

  def update(conn, %{"token" => token}) do
    case Accounts.confirm_user(token) do
      {:ok, _user} ->
        json(conn, %{status: "confirmed"})

      :error ->
        conn
        |> put_status(:unprocessable_entity)
        |> json(%{error: "Confirmation link is invalid or it has expired."})
    end
  end
end
`,
    },
    "add_auth_user_confirmation_json_controller",
  );

// Changes the signed-in user's email
const add_auth_account_email_json_controller = async ({
  AuthLibDir,
  AppNameCamel: _AppNameCamel,
  ApiNameCamel,
}: ApiAppData) =>
  generateFile(
    {
      dir: buildControllersDir(AuthLibDir),
      filename: "account_email_json_controller.ex",
      content: `defmodule ${ApiNameCamel}.AccountEmailJSONController do
  @moduledoc """
  Changes the signed-in user's email, verifying it first while require_2fa is on.

  ## Examples

      post("/users/email", AccountEmailJSONController, :create)
      put("/users/email", AccountEmailJSONController, :update)
  """
  use ${ApiNameCamel}, :controller

  alias ${ApiNameCamel}.Accounts.EmailChange

  # POST: saves the email, or answers "verify" after emailing a code to it
  def create(conn, %{"email" => email}) do
    case EmailChange.request(conn.assigns.current_user, email) do
      {:ok, :verify} -> json(conn, %{status: "verify", email: email})
      {:ok, user} -> json(conn, %{status: "changed", email: user.email})
      {:error, changeset} -> errors(conn, changeset)
    end
  end

  # PUT: finishes a verified change with the emailed code
  def update(conn, %{"email" => email, "code" => code}) do
    case EmailChange.confirm(conn.assigns.current_user, email, code) do
      {:ok, user} -> json(conn, %{status: "changed", email: user.email})
      {:error, :invalid_code} -> conn |> put_status(:unprocessable_entity) |> json(%{error: "invalid_code"})
      {:error, changeset} -> errors(conn, changeset)
    end
  end

  defp errors(conn, changeset),
    do:
      conn
      |> put_status(:unprocessable_entity)
      |> json(%{errors: Ecto.Changeset.traverse_errors(changeset, fn {message, _opts} -> message end)})
end
`,
    },
    "add_auth_account_email_json_controller",
  );

// Lists, links and removes OAuth accounts; finishes OAuth sign-up
const add_auth_oauth_account_json_controller = async ({
  AuthLibDir,
  AppNameCamel: _AppNameCamel,
  ApiNameCamel,
}: ApiAppData) =>
  generateFile(
    {
      dir: buildControllersDir(AuthLibDir),
      filename: "oauth_account_json_controller.ex",
      content: `defmodule ${ApiNameCamel}.OAuthAccountJSONController do
  @moduledoc """
  OAuth accounts: listing, linking and removing them on the account page, and finishing
  an OAuth sign-up once the person has chosen the account's email.

  ## Examples

      get("/users/oauth", OAuthAccountJSONController, :index)
      post("/oauth/signup", OAuthAccountJSONController, :signup)
  """
  use ${ApiNameCamel}, :controller

  alias ${ApiNameCamel}.Accounts.OAuthAccounts
  alias ${ApiNameCamel}.Accounts.Recovery

  def index(conn, _params),
    do:
      json(conn, %{data: conn.assigns.current_user |> OAuthAccounts.list() |> Enum.map(&show/1)})

  def delete(conn, %{"id" => id}) do
    case OAuthAccounts.unlink(conn.assigns.current_user, id) do
      {:ok, _token} -> json(conn, %{status: "removed"})
      {:error, _reason} -> conn |> put_status(:not_found) |> json(%{error: "not_found"})
    end
  end

  # The popup carries this token so the provider account links to the signed-in user
  def link(conn, _params),
    do: json(conn, %{token: OAuthAccounts.link_token(conn.assigns.current_user)})

  def signup_code(conn, %{"pending" => pending, "email" => email}) do
    case OAuthAccounts.send_signup_code(pending, email) do
      :ok ->
        json(conn, %{status: "sent"})

      {:error, reason} ->
        conn |> put_status(:unprocessable_entity) |> json(%{error: to_string(reason)})
    end
  end

  def signup(conn, %{"pending" => pending, "email" => email} = params) do
    case OAuthAccounts.complete_signup(pending, email, params["code"]) do
      {:ok, user} ->
        conn
        |> put_status(:created)
        |> ${ApiNameCamel}.UserSessionJSONController.signed_in(user, %{}, %{
          recovery_codes: Recovery.issue(user)
        })

      {:error, %Ecto.Changeset{} = changeset} ->
        conn
        |> put_status(:unprocessable_entity)
        |> json(%{
          errors: Ecto.Changeset.traverse_errors(changeset, fn {message, _opts} -> message end)
        })

      {:error, reason} ->
        conn |> put_status(:unprocessable_entity) |> json(%{error: to_string(reason)})
    end
  end

  defp show(token),
    do: Map.take(token, [:id, :provider, :provider_email, :inserted_at])
end
`,
    },
    "add_auth_oauth_account_json_controller",
  );

const add_auth_user_registration_json_controller = async ({
  AuthLibDir,
  ApiNameCamel,
}: ApiAppData) => {
  const dir = buildControllersDir(AuthLibDir),
    filename = "user_registration_json_controller.ex",
    content = `defmodule ${ApiNameCamel}.UserRegistrationJSONController do
  @moduledoc """
  Registers a user from the UI and signs them in.

  ## Examples

      post("/users/register", UserRegistrationJSONController, :create)
  """
  use ${ApiNameCamel}, :controller

  alias ${ApiNameCamel}.Accounts
  alias ${ApiNameCamel}.Accounts.{Recovery, TwoFactor}

  action_fallback(${ApiNameCamel}.FallbackController)

  def create(conn, params) do
    user_params = params["user"] || params

    case Accounts.register_user(user_params) do
      {:ok, user} ->
        if TwoFactor.email_unverified?(user),
          do: verify_email_first(conn, user),
          else: signed_up(conn, user)

      {:error, %Ecto.Changeset{} = changeset} ->
        {:error, changeset}
    end
  end

  defp verify_email_first(conn, user) do
    TwoFactor.deliver_email_code(user)
    conn |> put_status(:created) |> json(%{two_factor: TwoFactor.challenge_payload(user)})
  end

  defp signed_up(conn, user) do
        Accounts.deliver_user_confirmation_instructions(
          user,
          &${ApiNameCamel}.UIUrl.link(conn, "confirm", &1)
        )

        # Every new account gets recovery codes, shown once in the registration response.
        conn
        |> put_status(:created)
        |> ${ApiNameCamel}.UserSessionJSONController.signed_in(user, %{}, %{
          recovery_codes: Recovery.issue(user)
        })
  end
end
`;

  return generateFile({ dir, filename, content }, "add_auth_user_registration_json_controller");
};

const add_auth_user_session_json_controller = async ({ AuthLibDir, ApiNameCamel }: ApiAppData) => {
  const dir = buildControllersDir(AuthLibDir),
    filename = "user_session_json_controller.ex",
    content = `defmodule ${ApiNameCamel}.UserSessionJSONController do
  @moduledoc """
  Signs users in and out from the UI, and signs out every session.

  ## Examples

      post("/users/log_in", UserSessionJSONController, :create)
      delete("/users/log_out", UserSessionJSONController, :delete)
      delete("/users/sessions", UserSessionJSONController, :delete_all)
  """
  use ${ApiNameCamel}, :controller

  alias ${ApiNameCamel}.Accounts
  alias ${ApiNameCamel}.Accounts.TwoFactor
  alias ${ApiNameCamel}.UserAuth

  action_fallback(${ApiNameCamel}.FallbackController)

  def create(conn, params) do
    user_params = params["user"] || params
    email = user_params["email"]
    password = user_params["password"]

    if email && password do
      if user = Accounts.get_user_by_email_and_password(email, password) do
        if TwoFactor.required?(user),
          do:
            json(conn, %{
              two_factor: TwoFactor.challenge_payload(user)
            }),
          else: signed_in(conn, user, user_params)
      else
        conn
        |> put_status(:unauthorized)
        |> json(%{error: "Invalid email or password"})
      end
    else
      conn
      |> put_status(:unprocessable_entity)
      |> json(%{error: "Email and password are required"})
    end
  end

  @doc "Renders the signed-in user with a bearer token, as every sign-in path answers."
  def signed_in(conn, user, params \\\\ %{}, extra \\\\ %{}) do
    conn = UserAuth.log_in_user_json(conn, user, params)
    token = conn |> get_session(:user_token) |> Base.url_encode64()
    json(conn, Map.merge(${ApiNameCamel}.UserJSON.show(%{user: user, token: token}), extra))
  end

  def delete_all(conn, _params) do
    Accounts.revoke_all_user_sessions(conn.assigns.current_user)
    json(conn, %{status: "revoked"})
  end

  def delete(conn, _params) do
    conn
    |> UserAuth.log_out_user_json()
    |> put_view(json: ${ApiNameCamel}.UserJSON)
    |> render(:show, count: 1)
  end
end
`;

  return generateFile({ dir, filename, content }, "add_auth_user_session_json_controller");
};

const add_auth_user_settings_json_controller = async ({ AuthLibDir, ApiNameCamel }: ApiAppData) => {
  const dir = buildControllersDir(AuthLibDir),
    filename = "user_settings_json_controller.ex",
    content = `defmodule ${ApiNameCamel}.UserSettingsJSONController do
  @moduledoc """
  Shows and updates the signed-in user's settings for the UI.

  ## Examples

      get("/users/settings", UserSettingsJSONController, :show)
      put("/users/settings", UserSettingsJSONController, :update)
  """
  use ${ApiNameCamel}, :controller

  action_fallback ${ApiNameCamel}.FallbackController

  def show(conn, _params) do
    user = conn.assigns.current_user
    user_token = get_session(conn, :user_token)
    token = if user_token, do: Base.url_encode64(user_token), else: nil

    conn
    |> put_view(json: ${ApiNameCamel}.UserJSON)
    |> render(:show, user: user, token: token)
  end

  def update(conn, _params) do
    user = conn.assigns.current_user
    user_token = get_session(conn, :user_token)
    token = if user_token, do: Base.url_encode64(user_token), else: nil

    conn
    |> put_view(json: ${ApiNameCamel}.UserJSON)
    |> render(:show, user: user, token: token)
  end
end`;

  return generateFile({ dir, filename, content }, "add_auth_user_settings_json_controller");
};

const add_auth_changeset_json = async ({ AuthLibDir, ApiNameCamel }: ApiAppData) => {
  const dir = buildControllersDir(AuthLibDir),
    filename = "changeset_json.ex",
    content = `defmodule ${ApiNameCamel}.ChangesetJSON do
  @moduledoc """
  Renders changeset errors as JSON.

  ## Examples

      ${ApiNameCamel}.ChangesetJSON.error(%{changeset: changeset})
      # => %{errors: %{email: ["has already been taken"]}}
  """
  @doc """
  Renders changeset errors.
  """
  def error(%{changeset: changeset}) do
    %{errors: Ecto.Changeset.traverse_errors(changeset, &translate_error/1)}
  end

  defp translate_error({msg, opts}) do
    Enum.reduce(opts, msg, fn {key, value}, acc ->
      value_str = case value do
        v when is_list(v) -> inspect(v)
        v when is_atom(v) -> Atom.to_string(v)
        v -> to_string(v)
      end
      String.replace(acc, "%{#{key}}", value_str)
    end)
  end
end`;

  return generateFile({ dir, filename, content }, "add_auth_changeset_json");
};

export {
  add_auth_user_confirmation_controller,
  add_auth_user_registration_controller,
  add_auth_user_reset_password_controller,
  add_auth_user_session_controller,
  add_auth_user_settings_controller,
  add_auth_user_json,
  add_auth_user_registration_json_controller,
  add_auth_user_confirmation_json_controller,
  add_auth_ui_url,
  add_auth_account_email_json_controller,
  add_auth_oauth_account_json_controller,
  add_auth_user_session_json_controller,
  add_auth_user_settings_json_controller,
  add_auth_changeset_json,
};
