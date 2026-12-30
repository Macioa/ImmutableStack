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
import { generateFile, generateFiles } from "..";
import { ApiAppData } from "../add_api";

const browser_routes_test = ({
  AppNameCamel,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.BrowserRoutesTest do
  @moduledoc "The auth app has no pages: its browser routes open the UI, and a refused form says why."
  use ${ApiNameCamel}.ConnCase, async: false

  import ${ApiNameCamel}.AuthTestHelpers

  alias ${ApiNameCamel}.{Accounts, IthibatiHelpers, UIUrl}

  alias Ecto.Adapters.SQL.Sandbox

  setup %{conn: conn} do
    :ok = Sandbox.checkout(${AppNameCamel}.AuthRepo)
    Sandbox.mode(${AppNameCamel}.AuthRepo, {:shared, self()})
    IthibatiHelpers.claim_instance!()
    {:ok, ui: UIUrl.origin(conn)}
  end

  for path <- ~w(/users/log_in /users/register /users/reset_password /users/confirm) do
    test "GET #{path} opens the UI", %{conn: conn, ui: ui} do
      assert conn |> get(unquote(path)) |> redirected_to() == ui
    end
  end

  test "the settings open the UI once signed in", %{conn: conn, ui: ui} do
    assert conn |> browser(user()) |> get("/users/settings") |> redirected_to() == ui
  end

  test "emailed links open the UI with their token", %{conn: conn, ui: ui} do
    assert conn |> get("/users/confirm/abc") |> redirected_to() == ui <> "/?confirm=abc"

    {:ok, email} = Accounts.deliver_user_reset_password_instructions(user(), &"token:#{&1}")
    token = email |> inspect() |> token_in()

    assert conn |> get("/users/reset_password/#{token}") |> redirected_to() ==
             ui <> "/?reset=#{token}"
  end

  test "a refused form answers why", %{conn: conn} do
    signed_in = %{"user" => %{"email" => user().email, "password" => "not the password"}}
    assert conn |> post("/users/log_in", signed_in) |> response(401)
    refused = post(conn, "/users/register", %{"user" => %{"email" => "x", "password" => "y"}})
    assert json_response(refused, 422)["errors"]
  end

  test "a refused password change shows nothing but the errors", %{conn: conn} do
    body = %{
      "action" => "update_password",
      "current_password" => "not the password",
      "user" => %{"password" => "another long password"}
    }

    refused = conn |> browser(user()) |> put("/users/settings", body) |> json_response(422)
    assert refused == %{"errors" => %{"current_password" => ["is not valid"]}}
  end

  defp token_in(text), do: ~r/token:([\\w-]+)/ |> Regex.run(text) |> List.last()
end
`;

const buildControllersDir = (AuthLibDir: string) => join(AuthLibDir, "controllers");

const add_auth_user_confirmation_controller = async ({ AuthLibDir, ApiNameCamel }: ApiAppData) => {
  const dir = buildControllersDir(AuthLibDir),
    filename = "user_confirmation_controller.ex",
    content = `defmodule ${ApiNameCamel}.UserConfirmationController do
  @moduledoc """
  Browser routes for confirming an account and resending the confirmation email. The pages are the UI's.

  ## Examples

      get("/users/confirm", UserConfirmationController, :new)
      get("/users/confirm/:token", UserConfirmationController, :edit)
  """
  use ${ApiNameCamel}, :controller

  alias ${ApiNameCamel}.{Accounts, UIUrl}

  @doc "GET /users/confirm: opens the UI."
  def new(conn, _params), do: UIUrl.open(conn)

  @doc "POST /users/confirm: emails confirmation instructions when the email has an unconfirmed account."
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

  @doc "GET /users/confirm/:token: opens the UI, which confirms the account with the token."
  def edit(conn, %{"token" => token}), do: UIUrl.open(conn, "confirm", token)

  @doc """
  POST /users/confirm/:token: confirms the account, or redirects with an error when the link is invalid or expired.

  It never logs the user in, so a leaked token cannot give access to the account. An
  already-confirmed signed-in user is redirected without a warning: the link was likely visited already.
  """
  def update(conn, %{"token" => token}) do
    case Accounts.confirm_user(token) do
      {:ok, _} ->
        conn
        |> put_flash(:info, "User confirmed successfully.")
        |> redirect(to: ~p"/")

      :error ->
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
  Browser routes for registering a user. The page is the UI's.

  ## Examples

      get("/users/register", UserRegistrationController, :new)
      post("/users/register", UserRegistrationController, :create)
  """
  use ${ApiNameCamel}, :controller

  alias ${ApiNameCamel}.{AccountErrors, Accounts, UIUrl, UserAuth}

  @doc "GET /users/register: opens the UI."
  def new(conn, _params), do: UIUrl.open(conn)

  @doc "POST /users/register: creates the user, emails confirmation instructions and logs them in, or answers the errors."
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

      {:error, changeset} ->
        AccountErrors.refuse_form(conn, changeset)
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
  Browser routes for requesting a password reset and setting the new password. The pages are the UI's.

  ## Examples

      get("/users/reset_password", UserResetPasswordController, :new)
      put("/users/reset_password/:token", UserResetPasswordController, :update)
  """
  use ${ApiNameCamel}, :controller

  alias ${ApiNameCamel}.{AccountErrors, Accounts, UIUrl}

  plug :get_user_by_reset_password_token when action in [:edit, :update]

  @doc "GET /users/reset_password: opens the UI."
  def new(conn, _params), do: UIUrl.open(conn)

  @doc "POST /users/reset_password: emails reset instructions when the email has an account."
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

  @doc "GET /users/reset_password/:token: opens the UI, which asks for the new password, for a valid token."
  def edit(conn, %{"token" => token}), do: UIUrl.open(conn, "reset", token)

  @doc """
  PUT /users/reset_password/:token: sets the new password, or answers the errors.

  It never logs the user in, so a leaked token cannot give access to the account.
  """
  def update(conn, %{"user" => user_params}) do
    case Accounts.reset_user_password(conn.assigns.user, user_params) do
      {:ok, _} ->
        conn
        |> put_flash(:info, "Password reset successfully.")
        |> UIUrl.open()

      {:error, changeset} ->
        AccountErrors.refuse_form(conn, changeset)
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
  Browser routes for signing in and out. The page is the UI's.

  ## Examples

      get("/users/log_in", UserSessionController, :new)
      delete("/users/log_out", UserSessionController, :delete)
  """
  use ${ApiNameCamel}, :controller

  alias ${ApiNameCamel}.Accounts.PasswordSignIn
  alias ${ApiNameCamel}.{UIUrl, UserAuth}

  @doc "GET /users/log_in: opens the UI."
  def new(conn, _params), do: UIUrl.open(conn)

  @doc """
  POST /users/log_in: logs the user in with email and password, or answers why not.

  The error never discloses whether the email is registered, to prevent user enumeration. A locked
  out email or IP is refused, and a sign-in that needs a second factor continues in the UI.
  """
  def create(conn, %{"user" => user_params}) do
    %{"email" => email, "password" => password} = user_params

    case PasswordSignIn.check(email, password, conn.remote_ip) do
      {:ok, user} ->
        conn |> put_flash(:info, "Welcome back!") |> UserAuth.log_in_user(user, user_params)

      {:two_factor, _user} ->
        UIUrl.open(conn)

      {:error, :locked_out, message} ->
        refuse(conn, :too_many_requests, message)

      {:error, {:user_locked, _user}, message} ->
        refuse(conn, :forbidden, "#{message}. Sign in at #{UIUrl.origin(conn)} to see why and appeal.")

      {:error, :invalid_credentials, message} ->
        refuse(conn, :unauthorized, message)
    end
  end

  defp refuse(conn, status, message), do: conn |> put_status(status) |> text(message)

  @doc "DELETE /users/log_out: logs the user out."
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
  Browser routes for a user's settings and the email change confirmation link. The page is the UI's.

  ## Examples

      get("/users/settings", UserSettingsController, :edit)
      get("/users/settings/confirm_email/:token", UserSettingsController, :confirm_email)
  """
  use ${ApiNameCamel}, :controller

  alias ${ApiNameCamel}.{AccountErrors, Accounts, UIUrl, UserAuth}

  @doc "GET /users/settings: opens the UI."
  def edit(conn, _params), do: UIUrl.open(conn)

  @doc "PUT /users/settings: updates the email (action update_email) or the password (action update_password)."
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
        AccountErrors.refuse_form(conn, changeset)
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
        AccountErrors.refuse_form(conn, changeset)
    end
  end

  @doc "GET /users/settings/confirm_email/:token: applies the email change the token confirms."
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
end`;

  return generateFile({ dir, filename, content }, "add_auth_user_settings_controller");
};

/** The OpenAPI schemas the JSON controllers declare in __openapi__/0 */
const api_schemas = (ApiNameCamel: string) => `defmodule ${ApiNameCamel}.ApiSchemas do
  @moduledoc """
  OpenAPI schemas shared by the JSON controllers' \`__openapi__/0\` declarations: the user that
  ${ApiNameCamel}.UserJSON renders and the bodies every sign-in path answers with.

  ## Examples

      ${ApiNameCamel}.ApiSchemas.signed_in(%{recovery_codes: ${ApiNameCamel}.ApiSchemas.recovery_codes()})
  """

  @nullable_string %{type: ["string", "null"]}
  @timestamp %{type: "string", format: "date-time"}
  @uuid %{type: "string", format: "uuid"}

  @doc "A user as ${ApiNameCamel}.UserJSON renders it."
  def user,
    do: %{
      type: "object",
      required: ~w(id email confirmed_at access_tags accounts inserted_at updated_at),
      properties: %{
        id: @uuid,
        email: %{type: "string", format: "email"},
        confirmed_at: %{type: ["string", "null"], format: "date-time"},
        access_tags: %{type: "array", items: access_tag()},
        accounts: %{type: "array", items: account()},
        current_account_id: %{type: ["string", "null"], format: "uuid"},
        account_scope: %{type: ["string", "null"], enum: ["self", "subtree", nil]},
        inserted_at: @timestamp,
        updated_at: @timestamp
      }
    }

  defp access_tag,
    do: %{
      type: "object",
      required: ["name"],
      properties: %{name: %{type: "string"}, desc: @nullable_string}
    }

  @doc "A request body."
  def body(required, properties),
    do: %{type: "object", required: required, properties: properties}

  def uuid, do: @uuid
  def strings, do: %{type: "array", items: %{type: "string"}}

  @doc "What an account offers, who holds it, and what its admins may choose from."
  def account_access,
    do: %{
      type: "object",
      required: ~w(access tags groups people),
      properties: %{
        access: %{type: "array", items: offer()},
        tags: %{type: "array", items: access_tag()},
        groups: %{
          type: "array",
          items:
            body(~w(id label tags own), %{
              id: %{type: "string"},
              label: %{type: "string"},
              tags: strings(),
              own: %{type: "boolean"}
            })
        },
        people: %{type: "array", items: body(~w(user_id email), person())}
      }
    }

  defp offer,
    do:
      body(~w(id tag_id group_id label applies_to members locked holders), %{
        id: @uuid,
        tag_id: @nullable_string,
        group_id: @nullable_string,
        label: %{type: "string"},
        applies_to: %{type: "string", enum: ["account", "subaccounts"]},
        members: %{type: "boolean"},
        locked: %{type: "boolean"},
        holders: %{
          type: "array",
          items:
            body(
              ~w(user_id email expires_at),
              Map.put(person(), :expires_at, %{type: ["string", "null"], format: "date-time"})
            )
        }
      })

  defp person, do: %{user_id: @uuid, email: %{type: "string", format: "email"}}

  @doc """
  Adds the refusals a route can answer with to its responses.

      ApiSchemas.refusals(%{200 => ApiSchemas.empty()}, [401, 403])
  """
  def refusals(responses, statuses),
    do: Map.merge(responses, Map.new(statuses, &{&1, %{"$ref": "#/components/schemas/ErrorBody.t"}}))

  @doc "A response body that holds its result under data."
  def data(schema), do: %{type: "object", required: ["data"], properties: %{data: schema}}

  @doc "A member of an account. An inherited one is a member of the account above it named by from_account_id and from_account_name."
  def account_member,
    do: %{
      type: "object",
      required: ~w(user_id email role admin inherited from_account_id from_account_name),
      properties: %{
        user_id: @uuid,
        email: %{type: "string", format: "email"},
        role: %{type: "string", enum: ["owner", "member"]},
        admin: %{type: "boolean"},
        inherited: %{type: "boolean"},
        from_account_id: %{type: ["string", "null"], format: "uuid"},
        from_account_name: %{type: ["string", "null"]}
      }
    }

  @doc "An account, with the signed-in user's role there: their own, or inherited from above."
  def account,
    do: %{
      type: "object",
      required:
        ~w(id name parent_account_id owner_id depth role admin inherited inserted_at updated_at),
      properties: %{
        id: @uuid,
        name: @nullable_string,
        parent_account_id: %{type: ["string", "null"], format: "uuid"},
        owner_id: %{type: ["string", "null"], format: "uuid"},
        depth: %{type: "integer"},
        role: %{type: "string", enum: ["owner", "member"]},
        admin: %{type: "boolean"},
        inherited: %{type: "boolean"},
        inserted_at: @timestamp,
        updated_at: @timestamp
      }
    }

  @doc "An access token grant: a short-lived token for the API apps and its lifetime in seconds."
  def grant_properties,
    do: %{access_token: %{type: "string"}, expires_in: %{type: "integer"}}

  @doc "The user, plus any extra properties. Both tokens are only in HttpOnly cookies."
  def signed_in(extra \\\\ %{}),
    do: %{
      type: "object",
      required: ~w(data) ++ Enum.map(Map.keys(extra), &to_string/1),
      properties:
        %{data: user()}
        |> Map.merge(extra)
    }

  @doc "Why a locked user's sign-in is refused, with a token that can only appeal the lock."
  def user_locked,
    do:
      body(~w(error locked), %{
        error: %{type: "string"},
        recovery_codes: recovery_codes(),
        locked:
          body(~w(reason locked_at appeal token), %{
            reason: @nullable_string,
            locked_at: @timestamp,
            appeal: %{oneOf: [appeal(), %{type: "null"}]},
            token: @nullable_string
          })
      })

  @doc "One page of a list."
  def page(items),
    do:
      body(~w(data total), %{
        data: %{type: "array", items: items},
        total: %{type: "integer"}
      })

  @doc "An appeal as the person who made it sees it."
  def appeal,
    do:
      body(~w(id message status decision_reason decided_at inserted_at), %{
        id: @uuid,
        message: %{type: "string"},
        status: %{type: "string", enum: ["open", "reinstated", "declined", "closed"]},
        decision_reason: @nullable_string,
        decided_at: %{type: ["string", "null"], format: "date-time"},
        inserted_at: @timestamp
      })

  @doc "An appeal as the admins who decide it see it."
  def account_appeal do
    extra = %{
      user_id: @uuid,
      email: @nullable_string,
      change: %{type: "string"},
      reason: @nullable_string
    }

    appeal()
    |> Map.update!(:required, &(&1 ++ ~w(user_id email change reason)))
    |> Map.update!(:properties, &Map.merge(&1, extra))
  end

  @doc "What an admin changed, as the person it is about sees it."
  def notice,
    do:
      body(~w(id change made_by reason appealable dismissable appeal inserted_at), %{
        id: @uuid,
        change: %{type: "string"},
        made_by: %{type: "string"},
        reason: @nullable_string,
        appealable: %{type: "boolean"},
        dismissable: %{type: "boolean"},
        appeal: %{oneOf: [appeal(), %{type: "null"}]},
        inserted_at: @timestamp
      })

  @doc "A log entry, for admins."
  def admin_log,
    do:
      body(~w(id action change actor_email actor_role target_email reason inserted_at), %{
        id: @uuid,
        action: %{type: "string"},
        change: %{type: "string"},
        actor_email: @nullable_string,
        actor_role: %{
          type: "string",
          enum: ["app_admin", "account_admin", "owner", "inviter", "unknown"]
        },
        target_email: @nullable_string,
        reason: @nullable_string,
        inserted_at: @timestamp
      })

  @doc "A fresh batch of plaintext recovery codes, shown once."
  def recovery_codes, do: %{type: "array", items: %{type: "string"}}

  @doc "A body that only reports what happened, e.g. %{status: \\"sent\\"}."
  def status(value),
    do: %{
      type: "object",
      required: ["status"],
      properties: %{status: %{type: "string", enum: [value]}}
    }

  @doc "A request that carries no body fields."
  def empty, do: %{type: "object", properties: %{}, additionalProperties: false}
  @doc false
  def invitation,
    do: %{
      type: "object",
      required: ~w(id email note expires_at),
      properties: %{
        id: %{type: "string", format: "uuid"},
        email: %{type: ["string", "null"], format: "email"},
        note: %{type: ["string", "null"]},
        expires_at: %{type: "string", format: "date-time"}
      }
    }

  @doc false
  def created_invitation,
    do:
      invitation()
      |> Map.update!(:required, &["token" | &1])
      |> put_in([:properties, :token], %{type: "string"})

  @doc false
  def pending_signup,
    do: %{
      type: "object",
      required: ["pending", "email"],
      properties: %{
        pending: %{type: "string", description: "The pending OAuth sign-up from the callback"},
        email: %{type: "string", format: "email"}
      }
    }

  @doc false
  def passkey,
    do: %{
      type: "object",
      required: ~w(id label last_used_at inserted_at),
      properties: %{
        id: %{type: "string", format: "uuid"},
        label: %{type: ["string", "null"]},
        last_used_at: %{type: ["string", "null"], format: "date-time"},
        inserted_at: %{type: "string", format: "date-time"}
      }
    }

  @doc false
  def security,
    do: %{
      type: "object",
      required: ["data"],
      properties: %{
        data: %{
          type: "object",
          required:
            ~w(two_factor_enabled methods totp_enabled email_otp_enabled email_available required_by_server required_by_account has_password recovery_codes_remaining),
          properties: %{
            two_factor_enabled: %{type: "boolean"},
            methods: %{type: "array", items: %{type: "string", enum: ["totp", "email"]}},
            totp_enabled: %{type: "boolean"},
            email_otp_enabled: %{type: "boolean"},
            email_available: %{type: "boolean"},
            required_by_server: %{type: "boolean"},
            required_by_account: %{type: "boolean"},
            email_codes_allowed: %{type: "boolean"},
            setup_required: %{type: "boolean"},
            has_password: %{type: "boolean"},
            recovery_codes_remaining: %{type: "integer"}
          }
        }
      }
    }

  @doc false
  def account_security do
    pair = %{
      type: "object",
      required: ~w(require_2fa allow_email_codes),
      properties: %{require_2fa: %{type: "boolean"}, allow_email_codes: %{type: "boolean"}}
    }

    %{
      type: "object",
      required: ["data"],
      properties: %{
        data: %{
          type: "object",
          required: ~w(id require_2fa allow_email_codes inherited server can_edit),
          properties: %{
            id: %{type: "string", format: "uuid"},
            require_2fa: %{type: "boolean"},
            allow_email_codes: %{type: "boolean"},
            inherited: pair,
            server: pair,
            can_edit: %{type: "boolean"}
          }
        }
      }
    }
  end

  @doc false
  def settings, do: Map.put(signed_in(), :required, ["data"])

end
`;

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
  alias ${ApiNameCamel}.Accounts.User

  @type user_payload :: %{
          id: Ecto.UUID.t() | nil,
          email: String.t() | nil,
          confirmed_at: DateTime.t() | nil,
          access_tags: [map()],
          accounts: [${ApiNameCamel}.Accounts.account_entry() | nil],
          inserted_at: DateTime.t() | nil,
          updated_at: DateTime.t() | nil
        }

  @type current_account_payload :: %{
          current_account_id: Ecto.UUID.t() | nil,
          account_scope: String.t() | nil
        }

  @type response ::
          %{data: user_payload()}
          | %{data: [user_payload()], count: non_neg_integer()}
          | %{success_count: non_neg_integer(), fail_count: 0}

  @doc """
  Renders a user or list of users. With account:, the {id, scope} the access token is signed for
  (nil for none), so the UI reads the current account from the server and stores none itself.
  """

  @spec show(
          %{user: User.t(), account: term()}
          | %{user: User.t()}
          | %{users: [User.t()]}
          | %{count: non_neg_integer()}
        ) :: response()
  def show(%{user: user, account: account}),
    do: %{data: Map.merge(transform(user), current_account(account))}

  def show(%{user: user}) do
    %{data: transform(user)}
  end

  def show(%{users: users}) when is_list(users) do
    %{data: transform(users), count: length(users)}
  end

  def show(%{count: c}), do: %{success_count: c, fail_count: 0}

  @spec current_account(term()) :: current_account_payload()
  defp current_account({id, scope}), do: %{current_account_id: id, account_scope: scope}
  defp current_account(%{"account_id" => id, "scope" => scope}), do: current_account({id, scope})
  defp current_account(_none), do: %{current_account_id: nil, account_scope: nil}

  @spec transform([User.t()]) :: [user_payload()]
  @spec transform(User.t() | map()) :: user_payload()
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

  @spec transform_accounts(term()) :: [${ApiNameCamel}.Accounts.account_entry() | nil]
  defp transform_accounts(%Ecto.Association.NotLoaded{}), do: []
  defp transform_accounts(nil), do: []
  defp transform_accounts(accounts) when is_list(accounts), do: Enum.map(accounts, &transform_account/1)
  defp transform_accounts(_), do: []

  @spec transform_account(term()) :: ${ApiNameCamel}.Accounts.account_entry() | nil
  defp transform_account(account) when is_map(account) do
    %{
      id: Map.get(account, :id),
      name: Map.get(account, :name),
      parent_account_id: Map.get(account, :parent_account_id),
      owner_id: Map.get(account, :owner_id),
      depth: Map.get(account, :depth),
      role: Map.get(account, :role),
      admin: Map.get(account, :admin),
      inherited: Map.get(account, :inherited),
      inserted_at: Map.get(account, :inserted_at),
      updated_at: Map.get(account, :updated_at)
    }
  end

  defp transform_account(_), do: nil
end`;

  return Promise.all([
    generateFile({ dir, filename, content }, "add_auth_user_json"),
    generateFile(
      { dir, filename: "api_schemas.ex", content: api_schemas(ApiNameCamel) },
      "add_auth_user_json",
    ),
  ]).then((files) => files.flat());
};

const ui_url = ({ AppNameSnake, ApiNameCamel }: ApiAppData) => `defmodule ${ApiNameCamel}.UIUrl do
  @moduledoc """
  Links in auth emails open the UI, not the auth app: \`?reset=\`, \`?confirm=\` and
  \`?invite=\`. The UI runs on one of the origins CORS already allows, so the request's
  origin is used when it is one of them. The auth app has no pages of its own, so its browser
  routes open the UI too.

  ## Examples

      ${ApiNameCamel}.UIUrl.link(conn, "reset", token)
      # => "http://localhost:5173/?reset=<token>"
  """
  import Phoenix.Controller, only: [redirect: 2]
  import Plug.Conn, only: [get_req_header: 2]

  @doc "The UI link that carries a token as the given query param, e.g. /?reset=token."
  def link(conn, param, token), do: "#{origin(conn)}/?#{param}=#{token}"

  @doc "Redirects the browser to the UI."
  def open(conn), do: redirect(conn, external: origin(conn))

  @doc "Redirects the browser to the UI with a token, as link/3."
  def open(conn, param, token), do: redirect(conn, external: link(conn, param, token))

  @doc "The UI origin to link to: the request origin when CORS allows it, else the first allowed origin or the endpoint URL."
  def origin(conn) do
    origin = conn |> get_req_header("origin") |> List.first()
    if origin in origins(), do: origin, else: List.first(origins()) || ${ApiNameCamel}.Endpoint.url()
  end

  @doc "Whether an address someone sent opens on one of the UI's origins"
  def allowed?(url) when is_binary(url) do
    case URI.new(url) do
      {:ok, %{scheme: scheme, host: host, port: port}} when is_binary(host) ->
        URI.to_string(%URI{scheme: scheme, host: host, port: port}) in origins()

      _no_address ->
        false
    end
  end

  def allowed?(_url), do: false

  defp origins, do: List.wrap(Application.get_env(:${AppNameSnake}, CORSPlug)[:origin])
end
`;

/** Email links and the auth app's own browser routes open the UI, on an origin CORS allows */
const add_auth_ui_url = async (appData: ApiAppData) => {
  const { AuthLibDir, AuthTestDir } = appData;

  return generateFiles(
    [
      [AuthLibDir, "ui_url.ex", ui_url(appData)],
      [AuthTestDir, "browser_routes_test.exs", browser_routes_test(appData)],
    ],
    "add_auth_ui_url",
  );
};

/** Confirms an account from the ?confirm=<token> link */
const add_auth_user_confirmation_json_controller = async ({
  AppNameCamel: _AppNameCamel,
  AuthLibDir,
  ApiNameCamel,
}: ApiAppData) =>
  generateFile(
    {
      dir: buildControllersDir(AuthLibDir),
      filename: "user_confirmation_json_controller.ex",
      content: `defmodule ${ApiNameCamel}.UserConfirmationJSONController do
  @moduledoc """
  Confirms an account from the ?confirm=<token> link in the confirmation email. The token
  is in the path and the body is empty.

  ## Examples

      post("/users/confirm/:token", UserConfirmationJSONController, :update)
  """
  use ${ApiNameCamel}, :controller
  use ImmSpecNSwag.DeclareAuth

  @doc false
  def __openapi__,
    do: %{
      update: %{
        request: ${ApiNameCamel}.ApiSchemas.empty(),
        responses: %{200 => ${ApiNameCamel}.ApiSchemas.status("confirmed")}
      }
    }

  alias ${ApiNameCamel}.Accounts

  alias ImmSpecNSwag.ImmErrorBody, as: ErrorBody

  @doc "POST /api/users/confirm/:token: confirms the account the token belongs to."
  @auth :public
  def update(conn, %{"token" => token}) do
    case Accounts.confirm_user(token) do
      {:ok, _user} ->
        json(conn, ${ApiNameCamel}.ResponseBodies.status("confirmed"))

      :error ->
        conn
        |> put_status(:unprocessable_entity)
        |> json(ErrorBody.error("Confirmation link is invalid or it has expired."))
    end
  end
end
`,
    },
    "add_auth_user_confirmation_json_controller",
  );

/** Changes the signed-in user's email */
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

  Both actions answer @email_status: the status and the email, with status "verify" when a
  code was sent and "changed" once saved.

  ## Examples

      post("/users/email", AccountEmailJSONController, :create)
      put("/users/email", AccountEmailJSONController, :update)
  """
  use ${ApiNameCamel}, :controller
  use ImmSpecNSwag.DeclareAuth

  @email_status %{
    type: "object",
    required: ["status", "email"],
    properties: %{status: %{type: "string", enum: ["verify", "changed"]}, email: %{type: "string", format: "email"}}
  }

  @doc false
  def __openapi__,
    do: %{
      create: %{
        request: %{type: "object", required: ["email"], properties: %{email: %{type: "string", format: "email"}}},
        responses: %{200 => @email_status}
      },
      update: %{
        request: %{
          type: "object",
          required: ["email", "code"],
          properties: %{email: %{type: "string", format: "email"}, code: %{type: "string"}}
        },
        responses: %{200 => @email_status}
      }
    }

  alias ${ApiNameCamel}.Accounts.EmailChange

  alias ImmSpecNSwag.ImmErrorBody, as: ErrorBody

  @doc "POST /api/users/email: saves the new email, or emails a verification code to it first."
  @auth :user
  def create(conn, %{"email" => email}) do
    case EmailChange.request(conn.assigns.current_user, email) do
      {:ok, :verify} -> json(conn, ${ApiNameCamel}.ResponseBodies.email_status("verify", email))
      {:ok, user} -> json(conn, ${ApiNameCamel}.ResponseBodies.email_status("changed", user.email))
      {:error, changeset} -> errors(conn, changeset)
    end
  end

  @doc "PUT /api/users/email: saves the new email once the code sent to it is entered."
  @auth :user
  def update(conn, %{"email" => email, "code" => code}) do
    case EmailChange.confirm(conn.assigns.current_user, email, code) do
      {:ok, user} ->
        json(conn, ${ApiNameCamel}.ResponseBodies.email_status("changed", user.email))

      {:error, :invalid_code} ->
        conn |> put_status(:unprocessable_entity) |> json(ErrorBody.error("invalid_code"))

      {:error, changeset} ->
        errors(conn, changeset)
    end
  end

  defp errors(conn, changeset),
    do:
      conn
      |> put_status(:unprocessable_entity)
      |> json(ErrorBody.field_errors(changeset))
end
`,
    },
    "add_auth_account_email_json_controller",
  );

/** Lists, links and removes OAuth accounts; finishes OAuth sign-up */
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

  Rows are plain maps (show/1), so @field_types can only say each is a map of strings. The
  bodies are built inline and declared in __openapi__/0 for mix swagger.update.

  ## Examples

      get("/users/oauth", OAuthAccountJSONController, :index)
      post("/oauth/signup", OAuthAccountJSONController, :signup)
  """
  use ${ApiNameCamel}, :controller
  use ImmSpecNSwag.DeclareAuth

  alias ${ApiNameCamel}.Accounts.OAuthAccounts
  alias ${ApiNameCamel}.Accounts.Recovery
  alias ${ApiNameCamel}.ApiSchemas

  alias ImmSpecNSwag.ImmErrorBody, as: ErrorBody

  Module.register_attribute(__MODULE__, :field_types, persist: true)
  @field_types data: {:array, {:map, :string}}

  @doc false
  def __openapi__,
    do: %{
      index: %{
        responses: %{
          200 => %{
            type: "object",
            required: ["data"],
            properties: %{
              data: %{
                type: "array",
                items: %{
                  type: "object",
                  required: ~w(id provider provider_email inserted_at),
                  properties: %{
                    id: %{type: "string", format: "uuid"},
                    provider: %{type: "string"},
                    provider_email: %{type: ["string", "null"], format: "email"},
                    inserted_at: %{type: "string", format: "date-time"}
                  }
                }
              }
            }
          }
        }
      },
      delete: %{responses: %{200 => ApiSchemas.status("removed")}},
      link: %{
        request: ApiSchemas.empty(),
        responses: %{
          200 => %{
            type: "object",
            required: ["token"],
            properties: %{token: %{type: "string", description: "Carried by the OAuth popup to link the provider account"}}
          }
        }
      },
      signup_code: %{
        request: ApiSchemas.pending_signup(),
        responses: %{200 => ApiSchemas.status("sent")}
      },
      signup: %{
        request:
          ApiSchemas.pending_signup()
          |> put_in([:properties, :code], %{type: "string", description: "The code emailed by signup_code"}),
        responses: %{201 => ApiSchemas.signed_in(%{recovery_codes: ApiSchemas.recovery_codes()})}
      }
    }

  @doc "GET /api/users/oauth: lists the provider accounts linked to the current user."
  @auth :user
  def index(conn, _params),
    do:
      json(conn, ${ApiNameCamel}.ResponseBodies.data(conn.assigns.current_user |> OAuthAccounts.list() |> Enum.map(&${ApiNameCamel}.ResponseBodies.oauth_account/1)))

  @doc "DELETE /api/users/oauth/:id: unlinks a provider account from the current user."
  @auth :user
  def delete(conn, %{"id" => id}) do
    case OAuthAccounts.unlink(conn.assigns.current_user, id) do
      {:ok, _token} -> json(conn, ${ApiNameCamel}.ResponseBodies.status("removed"))
      {:error, _reason} -> conn |> put_status(:not_found) |> json(ErrorBody.error("not_found"))
    end
  end

  @doc "POST /api/users/oauth/link: answers a short-lived token the OAuth popup carries so the provider account links to the signed-in user instead of signing in."
  @auth :user
  def link(conn, _params),
    do: json(conn, ${ApiNameCamel}.ResponseBodies.link_token(OAuthAccounts.link_token(conn.assigns.current_user)))

  @doc "POST /api/oauth/signup/code: emails the code that verifies the email chosen for an OAuth sign-up."
  @auth :public
  def signup_code(conn, %{"pending" => pending, "email" => email}) do
    case OAuthAccounts.send_signup_code(pending, email) do
      :ok ->
        json(conn, ${ApiNameCamel}.ResponseBodies.status("sent"))

      {:error, reason} ->
        conn |> put_status(:unprocessable_entity) |> json(ErrorBody.error(to_string(reason)))
    end
  end

  @doc "POST /api/oauth/signup: creates the user from a pending OAuth sign-up with the chosen email and signs them in."
  @auth :public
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
        |> json(ErrorBody.field_errors(changeset))

      {:error, reason} ->
        conn |> put_status(:unprocessable_entity) |> json(ErrorBody.error(to_string(reason)))
    end
  end
end
`,
    },
    "add_auth_oauth_account_json_controller",
  );

const add_auth_user_registration_json_controller = async ({
  AppNameCamel: _AppNameCamel,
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
  use ImmSpecNSwag.DeclareAuth

  alias ${ApiNameCamel}.Accounts
  alias ${ApiNameCamel}.Accounts.{Recovery, TwoFactor}

  action_fallback(${ApiNameCamel}.FallbackController)

  @doc """
  POST /api/users/register: registers the user and answers them signed in, or with the changeset errors.

  Every new account gets recovery codes, shown once in the registration response. An invitation
  token joins the user to the account it is for; one that cannot be used refuses the registration.
  """
  @auth :public
  def create(conn, params) do
    user_params = params["user"] || params

    case Accounts.register_user(user_params, invitation: params["invitation"]) do
      {:ok, user} ->
        if TwoFactor.email_unverified?(user),
          do: verify_email_first(conn, user),
          else: signed_up(conn, user)

      {:error, %Ecto.Changeset{} = changeset} ->
        {:error, changeset}

      {:error, reason} ->
        {:error, :unprocessable_entity, reason}
    end
  end

  defp verify_email_first(conn, user) do
    TwoFactor.deliver_email_code(user)
    conn |> put_status(:created) |> json(${ApiNameCamel}.ResponseBodies.two_factor(TwoFactor.challenge_payload(user)))
  end

  defp signed_up(conn, user) do
        Accounts.deliver_user_confirmation_instructions(
          user,
          &${ApiNameCamel}.UIUrl.link(conn, "confirm", &1)
        )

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

const add_auth_user_session_json_controller = async ({
  AppNameCamel: _AppNameCamel,
  AuthLibDir,
  ApiNameCamel,
}: ApiAppData) => {
  const dir = buildControllersDir(AuthLibDir),
    filename = "user_session_json_controller.ex",
    content = `defmodule ${ApiNameCamel}.UserSessionJSONController do
  @moduledoc """
  Signs users in and out from the UI, and signs out every session.

  ## Examples

      post("/users/log_in", UserSessionJSONController, :create)
      delete("/users/log_out", UserSessionJSONController, :delete)
      delete("/users/sessions", UserSessionJSONController, :delete_all)

  Log in takes email and password, at the top level or under "user"; a 200 is the signed-in
  user, or the second-factor challenge when 2FA is on.
  """
  use ${ApiNameCamel}, :controller
  use ImmSpecNSwag.DeclareAuth

  alias ${ApiNameCamel}.Accounts
  alias ${ApiNameCamel}.Accounts.{Appeals, PasswordSignIn, SignInLockout, TwoFactor}
  alias ${ApiNameCamel}.UserAuth

  alias ImmSpecNSwag.ImmErrorBody, as: ErrorBody

  action_fallback(${ApiNameCamel}.FallbackController)

  @doc false
  def __openapi__,
    do: %{
      create: %{
        request: %{
          type: "object",
          properties: %{
            email: %{type: "string", format: "email"},
            password: %{type: "string"},
            user: %{
              type: "object",
              properties: %{email: %{type: "string", format: "email"}, password: %{type: "string"}}
            }
          }
        },
        responses: %{
          200 => %{
            oneOf: [
              ${ApiNameCamel}.ApiSchemas.signed_in(),
              %{
                type: "object",
                required: ["two_factor"],
                properties: %{
                  two_factor: %{
                    type: "object",
                    required: ~w(challenge methods verify_email),
                    properties: %{
                      challenge: %{type: "string"},
                      methods: %{type: "array", items: %{type: "string", enum: ["totp", "email"]}},
                      verify_email: %{type: "boolean"}
                    }
                  }
                }
              }
            ]
          },
          403 => ${ApiNameCamel}.ApiSchemas.user_locked()
        }
      },
      delete_all: %{responses: %{200 => ${ApiNameCamel}.ApiSchemas.status("revoked")}}
    }

  defp two_factor_challenge(conn, user) do
    if TwoFactor.email_unverified?(user), do: TwoFactor.deliver_email_code(user)
    json(conn, ${ApiNameCamel}.ResponseBodies.two_factor(TwoFactor.challenge_payload(user)))
  end

  @doc "POST /api/users/log_in: checks email and password and answers the signed-in user, or a second-factor challenge when one is required."
  @auth :public
  def create(conn, params) do
    user_params = params["user"] || params
    email = user_params["email"]
    password = user_params["password"]

    if email && password do
      email |> PasswordSignIn.check(password, conn.remote_ip) |> answer(conn, user_params)
    else
      conn
      |> put_status(:unprocessable_entity)
      |> json(ErrorBody.error("Email and password are required"))
    end
  end

  defp answer({:two_factor, user}, conn, _params), do: two_factor_challenge(conn, user)
  defp answer({:ok, user}, conn, params), do: signed_in(conn, user, params)
  defp answer({:error, :locked_out, _message}, conn, _params), do: locked(conn)

  defp answer({:error, {:user_locked, user}, _message}, conn, _params),
    do: user_locked(conn, user)

  defp answer({:error, :invalid_credentials, message}, conn, _params),
    do: conn |> put_status(:unauthorized) |> json(ErrorBody.error(message))

  @doc "Answers a sign-in refused while its email or IP is locked out."
  def locked(conn),
    do:
      conn
      |> put_status(:too_many_requests)
      |> json(ErrorBody.error(SignInLockout.message()))

  @doc "Answers a sign-in of someone an admin locked with why, and a token to appeal it. It opens no session."
  def user_locked(conn, user, extra \\\\ %{}),
    do:
      conn
      |> put_status(:forbidden)
      |> json(user |> Appeals.locked() |> ${ApiNameCamel}.ResponseBodies.user_locked(extra))

  @doc "Signs the user in with HttpOnly cookies and renders the user, as every sign-in path answers."
  def signed_in(conn, user, params \\\\ %{}, extra \\\\ %{}) do
    SignInLockout.succeeded(SignInLockout.keys(user.email, conn.remote_ip))
    conn = UserAuth.log_in_user_json(conn, user, params)
    user_json = ${ApiNameCamel}.UserJSON.show(%{user: Accounts.put_accounts(user), account: Accounts.ApiToken.default_account(user)})
    json(conn, ${ApiNameCamel}.ResponseBodies.signed_in(user_json, extra))
  end

  @doc "DELETE /api/users/sessions: revokes every session of the current user."
  @auth :user
  def delete_all(conn, _params) do
    Accounts.revoke_all_user_sessions(conn.assigns.current_user)
    json(conn, ${ApiNameCamel}.ResponseBodies.status("revoked"))
  end

  @doc "DELETE /api/users/log_out: ends the current session."
  @auth :public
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

const add_auth_user_settings_json_controller = async ({
  AppNameCamel: _AppNameCamel,
  AuthLibDir,
  ApiNameCamel,
}: ApiAppData) => {
  const dir = buildControllersDir(AuthLibDir),
    filename = "user_settings_json_controller.ex",
    content = `defmodule ${ApiNameCamel}.UserSettingsJSONController do
  @moduledoc """
  Shows and updates the signed-in user's settings for the UI.

  ## Examples

      get("/users/settings", UserSettingsJSONController, :show)
      put("/users/settings", UserSettingsJSONController, :update)

  The bodies are built inline and declared in __openapi__/0 for mix swagger.update; the
  token fields come with a session.
  """
  use ${ApiNameCamel}, :controller
  use ImmSpecNSwag.DeclareAuth

  alias ${ApiNameCamel}.Plugs.ApiAuth

  action_fallback ${ApiNameCamel}.FallbackController

  @doc false
  def __openapi__,
    do: %{
      show: %{responses: %{200 => ${ApiNameCamel}.ApiSchemas.settings()}},
      update: %{
        request: ${ApiNameCamel}.ApiSchemas.empty(),
        responses: %{200 => ${ApiNameCamel}.ApiSchemas.settings()}
      }
    }

  @doc "GET /api/users/settings: answers the current user."
  @auth :user
  def show(conn, _params) do
    user = ${ApiNameCamel}.Accounts.put_accounts(conn.assigns.current_user)

    conn
    |> put_view(json: ${ApiNameCamel}.UserJSON)
    |> render(:show, user: user, account: token_account(conn))
  end

  @doc "PUT /api/users/settings: updates the current user settings."
  @auth :user
  def update(conn, _params) do
    user = ${ApiNameCamel}.Accounts.put_accounts(conn.assigns.current_user)

    conn
    |> put_view(json: ${ApiNameCamel}.UserJSON)
    |> render(:show, user: user, account: token_account(conn))
  end

  defp token_account(conn) do
    case get_req_header(conn, "authorization") do
      ["Bearer " <> token] -> ApiAuth.token_account(token)
      _none -> ApiAuth.token_account(conn.req_cookies[${ApiNameCamel}.UserAuth.access_cookie()])
    end
  end
end`;

  return generateFile({ dir, filename, content }, "add_auth_user_settings_json_controller");
};

const add_auth_changeset_json = async ({
  AppNameCamel: _AppNameCamel,
  AuthLibDir,
  ApiNameCamel,
}: ApiAppData) => {
  const dir = buildControllersDir(AuthLibDir),
    filename = "changeset_json.ex",
    content = `defmodule ${ApiNameCamel}.ChangesetJSON do
  @moduledoc """
  Renders changeset errors as JSON, with their messages filled in.

  ## Examples

      ${ApiNameCamel}.ChangesetJSON.error(%{changeset: changeset})
      # => %{errors: %{email: ["has already been taken"]}}
  """
  alias ImmSpecNSwag.ImmErrorBody, as: ErrorBody

  @doc "Renders changeset errors."
  @spec error(%{changeset: Ecto.Changeset.t()}) :: ErrorBody.field_errors()
  def error(%{changeset: changeset}), do: ErrorBody.field_errors(changeset)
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
