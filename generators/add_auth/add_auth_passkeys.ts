/**
 * Passkeys, recovery codes, invitations and the first-account claim (ithibati).
 * Templates mirror a verified sample app; app names are interpolated.
 *
 * @module generators/add_auth/add_auth_passkeys
 * @example
 * ```ts
 * import { add_auth_passkey_handler } from "@/generators/add_auth/add_auth_passkeys";
 * add_auth_passkey_handler(apiAppData);
 * ```
 */
import { join } from "../../utils/path";
import { generateFile } from "..";
import { ApiAppData } from "../add_api";

const add_auth_passkey_handler = async ({
  AppDir,
  AppNameSnake,
  AppNameCamel,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) =>
  generateFile(
    {
      dir: join(
        AppDir || "",
        `${AppNameSnake}_${ApiNameSnake}/lib/${AppNameSnake}_${ApiNameSnake}`,
      ),
      filename: "passkeys.ex",
      content: `defmodule ${ApiNameCamel}.Passkeys do
  @moduledoc """
  Ithibati handler: passkey ceremonies answer with the same JSON and bearer
  token as password login, so the UI treats every sign-in alike.

  ## Examples

      # config: config :ithibati, handler: ${ApiNameCamel}.Passkeys
      ${ApiNameCamel}.Passkeys.relying_party()

  A signed-in user enrolls another passkey on their own account.

  Under require_2fa an unverified email is verified with an emailed code before any session.

  Passkeys are bound to the RP ID (the host); the UI runs on its own port, so the same fixed
  origin list the CORS plug allows is trusted.

  Without a token registration stays open; with one the invitation must still be pending.
  """
  @behaviour Ithibati.Web.Handler

  import Phoenix.Controller, only: [json: 2]
  import Plug.Conn, only: [get_session: 2]

  alias Ecto.Multi
  alias Ithibati.Identity.{Grant, Instance, Invitations, Passkeys}

  alias ${ApiNameCamel}.Accounts
  alias ${ApiNameCamel}.Accounts.AccountInvitations
  alias ${ApiNameCamel}.Accounts.Recovery
  alias ${ApiNameCamel}.Accounts.TwoFactor
  alias ${ApiNameCamel}.Accounts.User
  alias ${ApiNameCamel}.{UserAuth, UserSessionJSONController}

  alias ${AppNameCamel}.AuthRepo, as: Repo

  @impl true
  def registration_subject(%{assigns: %{current_user: %User{} = user}}, _params), do: {:ok, user}

  def registration_subject(_conn, %{"token" => token} = params) do
    case Invitations.fetch(token) do
      nil ->
        {:error, :invitation_unknown}

      invitation ->
        if Invitations.open?(invitation), do: new_email(params), else: {:ok, invitation.email}
    end
  end

  def registration_subject(conn, params) do
    if Accounts.operator_claim?() and Instance.needs_setup?() and
         not Instance.authorized?(get_session(conn, :initial_claim_authorization)),
       do: {:error, :setup_authorization_required},
       else: new_email(params)
  end

  defp new_email(%{"email" => email}) do
    %User{}
    |> User.identifier_changeset(%{"email" => email})
    |> Ecto.Changeset.apply_action(:insert)
    |> case do
      {:ok, user} -> {:ok, user.email}
      {:error, _changeset} -> {:error, :invalid_email}
    end
  end

  defp new_email(_params), do: {:error, :email_required}

  @impl true
  def register(conn, key_attrs, %User{} = user, params) do
    case Passkeys.add_key(user, Passkeys.key_attrs(key_attrs, params["label"])) do
      {:ok, key} -> {:ok, json(conn, ${ApiNameCamel}.ResponseBodies.data(Map.take(key, [:id, :label, :inserted_at])))}
      error -> error
    end
  end

  def register(conn, key_attrs, email, params) do
    Multi.new()
    |> Multi.insert(:account, User.identifier_changeset(%User{}, %{"email" => email}))
    |> AccountInvitations.accept(params["token"])
    |> Accounts.claim_first_account(get_session(conn, :initial_claim_authorization))
    |> Accounts.create_personal_account()
    |> Grant.with_key_and_codes(key_attrs, count: Recovery.count())
    |> Repo.transaction()
    |> case do
      {:ok, %{account: user, recovery_codes: codes} = changes} ->
        AccountInvitations.announce(changes)
        {:ok, verify_email_or(conn, user, &signed_in(&1, user, %{recovery_codes: codes}))}

      {:error, :account, changeset, _} ->
        {:error, taken_or_invalid(changeset)}

      {:error, _step, reason, _changes} ->
        {:error, reason}
    end
  end

  @impl true
  def authenticate(conn, %User{locked_at: %DateTime{}} = user),
    do: {:ok, UserSessionJSONController.user_locked(conn, user)}

  def authenticate(conn, user), do: {:ok, verify_email_or(conn, user, &signed_in(&1, user))}

  defp verify_email_or(conn, user, sign_in) do
    if TwoFactor.email_unverified?(user) do
      TwoFactor.deliver_email_code(user)
      json(conn, ${ApiNameCamel}.ResponseBodies.two_factor(TwoFactor.challenge_payload(user)))
    else
      sign_in.(conn)
    end
  end

  @impl true
  def recovered(conn, %User{locked_at: %DateTime{}} = user, fresh) when fresh != nil,
    do: {:ok, UserSessionJSONController.user_locked(conn, user, %{recovery_codes: fresh})}

  def recovered(conn, user, nil), do: authenticate(conn, user)
  def recovered(conn, user, fresh), do: {:ok, signed_in(conn, user, %{recovery_codes: fresh})}

  @impl true
  def relying_party(_conn, {rp_id, origin}),
    do: {rp_id, Enum.uniq([origin | Application.get_env(:${AppNameSnake}, CORSPlug)[:origin] || []])}

  defp signed_in(conn, user, extra \\\\ %{}) do
    conn = UserAuth.log_in_user_json(conn, user)
    user_json = ${ApiNameCamel}.UserJSON.show(%{user: Accounts.put_accounts(user), account: Accounts.ApiToken.default_account(user)})
    json(conn, ${ApiNameCamel}.ResponseBodies.signed_in(user_json, extra))
  end

  defp taken_or_invalid(changeset),
    do:
      if(Ithibati.Schema.User.identifier_taken?(changeset),
        do: :email_taken,
        else: :invalid_email
      )
end
`,
    },
    "add_auth_passkey_handler",
  );

const add_auth_invitation_schema = async ({
  AppDir,
  AppNameSnake,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) =>
  generateFile(
    {
      dir: join(
        AppDir || "",
        `${AppNameSnake}_${ApiNameSnake}/lib/${AppNameSnake}_${ApiNameSnake}/accounts`,
      ),
      filename: "invitation.ex",
      content: `defmodule ${ApiNameCamel}.Accounts.Invitation do
  @moduledoc """
  Ecto schema for an invitation: an emailed, single-use link that lets a new user register
  (through Ithibati). With an account_id, accepting it joins that account too, see
  \`${ApiNameCamel}.Accounts.AccountInvitations\`.

  ## Examples

      %${ApiNameCamel}.Accounts.Invitation{}
      |> ${ApiNameCamel}.Accounts.Invitation.changeset(%{email: "ada@example.com"})
  """
  use Ecto.Schema

  use Ithibati.Schema.Invitation,
    identifier: :email,
    format: Ithibati.Schema.Identifier.email_format()

  @primary_key {:id, :binary_id, autogenerate: true}
  @foreign_key_type :binary_id

  schema "invitations" do
    ithibati_invitation()
    belongs_to(:account, ${ApiNameCamel}.Accounts.Account)
    timestamps(type: :utc_datetime_usec)
  end

  @doc "Casts and validates an invitation."
  def changeset(invitation, attrs, opts \\\\ []) do
    invitation
    |> invitation_changeset(attrs, opts)
    |> Ecto.Changeset.update_change(:note, &${ApiNameCamel}.Accounts.PlainText.clean/1)
  end
end
`,
    },
    "add_auth_invitation_schema",
  );

const add_auth_passkey_json_controller = async ({
  AppNameCamel: _AppNameCamel,
  AppDir,
  AppNameSnake,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) =>
  generateFile(
    {
      dir: join(
        AppDir || "",
        `${AppNameSnake}_${ApiNameSnake}/lib/${AppNameSnake}_${ApiNameSnake}/controllers`,
      ),
      filename: "passkey_json_controller.ex",
      content: `defmodule ${ApiNameCamel}.PasskeyJSONController do
  @moduledoc """
  Lists, renames and removes the signed-in user's passkeys.

  ## Examples

      get("/users/passkeys", PasskeyJSONController, :index)
      put("/users/passkeys/:id", PasskeyJSONController, :update)
      delete("/users/passkeys/:id", PasskeyJSONController, :delete)

  Rows are plain maps (show/1), so @field_types can only say each is a map of strings.

  The bodies are built inline and declared in __openapi__/0 for mix swagger.update.

  Password accounts may drop their last passkey; passkey-only accounts may not.
  """
  use ${ApiNameCamel}, :controller
  use ImmSpecNSwag.DeclareAuth

  alias Ithibati.Identity.Passkeys

  alias ImmSpecNSwag.ImmErrorBody, as: ErrorBody

  Module.register_attribute(__MODULE__, :field_types, persist: true)
  @field_types data: {:array, {:map, :string}}

  @doc false
  def __openapi__,
    do: %{
      index: %{responses: %{200 => %{type: "object", required: ["data"], properties: %{data: %{type: "array", items: ${ApiNameCamel}.ApiSchemas.passkey()}}}}},
      update: %{
        request: %{type: "object", required: ["label"], properties: %{label: %{type: "string"}}},
        responses: %{200 => %{type: "object", required: ["data"], properties: %{data: ${ApiNameCamel}.ApiSchemas.passkey()}}}
      },
      delete: %{responses: %{200 => %{type: "object", required: ["data"], properties: %{data: ${ApiNameCamel}.ApiSchemas.passkey()}}}}
    }

  @doc "GET /api/users/passkeys: lists the current user passkeys."
  @auth :user
  def index(conn, _params),
    do:
      json(conn, ${ApiNameCamel}.ResponseBodies.data(conn.assigns.current_user |> Passkeys.list_keys() |> Enum.map(&${ApiNameCamel}.ResponseBodies.passkey/1)))

  @doc "PUT /api/users/passkeys/:id: renames a passkey."
  @auth :user
  def update(conn, %{"id" => id, "label" => label}),
    do: conn.assigns.current_user |> Passkeys.rename_key(id, label) |> reply(conn)

  @doc "DELETE /api/users/passkeys/:id: removes a passkey."
  @auth :user
  def delete(%{assigns: %{current_user: user}} = conn, %{"id" => id}),
    do:
      user
      |> Passkeys.delete_key(id, last: if(user.hashed_password, do: :allow, else: :refuse))
      |> reply(conn)

  defp reply({:ok, key}, conn), do: json(conn, ${ApiNameCamel}.ResponseBodies.data(${ApiNameCamel}.ResponseBodies.passkey(key)))

  defp reply({:error, reason}, conn),
    do: conn |> put_status(:unprocessable_entity) |> json(ErrorBody.error(reason))
end
`,
    },
    "add_auth_passkey_json_controller",
  );

const add_auth_recovery_code_json_controller = async ({
  AppNameCamel: _AppNameCamel,
  AppDir,
  AppNameSnake,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) =>
  generateFile(
    {
      dir: join(
        AppDir || "",
        `${AppNameSnake}_${ApiNameSnake}/lib/${AppNameSnake}_${ApiNameSnake}/controllers`,
      ),
      filename: "recovery_code_json_controller.ex",
      content: `defmodule ${ApiNameCamel}.RecoveryCodeJSONController do
  @moduledoc """
  Shows how many recovery codes the signed-in user has left and issues a new batch.

  ## Examples

      get("/users/recovery_codes", RecoveryCodeJSONController, :show)
      post("/users/recovery_codes", RecoveryCodeJSONController, :create)

  The bodies are built inline and declared in __openapi__/0 for mix swagger.update.

  Issuing codes invalidates the old batch; the new codes are shown once and never again.
  """
  use ${ApiNameCamel}, :controller
  use ImmSpecNSwag.DeclareAuth

  alias Ithibati.Identity.RecoveryCodes

  alias ${ApiNameCamel}.Accounts.Recovery
  alias ${ApiNameCamel}.ApiSchemas

  Module.register_attribute(__MODULE__, :field_types, persist: true)
  @field_types remaining: :integer

  @doc false
  def __openapi__,
    do: %{
      show: %{responses: %{200 => %{type: "object", required: ["remaining"], properties: %{remaining: %{type: "integer"}}}}},
      create: %{
        request: ApiSchemas.empty(),
        responses: %{200 => %{type: "object", required: ["recovery_codes"], properties: %{recovery_codes: ApiSchemas.recovery_codes()}}}
      }
    }

  @doc "GET /api/users/recovery_codes: answers how many recovery codes are left."
  @auth :user
  def show(conn, _params),
    do: json(conn, ${ApiNameCamel}.ResponseBodies.recovery_remaining(RecoveryCodes.remaining(conn.assigns.current_user)))

  @doc "POST /api/users/recovery_codes: issues a fresh batch of recovery codes, shown once."
  @auth :user
  def create(conn, _params),
    do: json(conn, ${ApiNameCamel}.ResponseBodies.recovery_codes(Recovery.issue(conn.assigns.current_user)))
end
`,
    },
    "add_auth_recovery_code_json_controller",
  );

const add_auth_invitation_json_controller = async ({
  AppDir,
  AppNameSnake,
  AppNameCamel,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) =>
  generateFile(
    {
      dir: join(
        AppDir || "",
        `${AppNameSnake}_${ApiNameSnake}/lib/${AppNameSnake}_${ApiNameSnake}/controllers`,
      ),
      filename: "invitation_json_controller.ex",
      content: `defmodule ${ApiNameCamel}.InvitationJSONController do
  @moduledoc """
  Lists, sends and withdraws invitations for operators.

  ## Examples

      get("/invitations", InvitationJSONController, :index)
      post("/invitations", InvitationJSONController, :create)
      delete("/invitations/:id", InvitationJSONController, :delete)

  Rows are plain maps (show/1), so @field_types can only say each is a map of strings.

  The bodies are built inline and declared in __openapi__/0 for mix swagger.update.

  With an email the invitation is locked to it, and emailed to them; without one the invitee picks their own.
  """
  use ${ApiNameCamel}, :controller
  use ImmSpecNSwag.DeclareAuth

  alias Ithibati.Identity.Invitations

  alias ${ApiNameCamel}.Accounts.{AccountInvitations, Invitation, UserNotifier}
  alias ${ApiNameCamel}.AdminChange

  alias ${AppNameCamel}.AuthRepo, as: Repo
  alias ImmSpecNSwag.ImmErrorBody, as: ErrorBody

  alias ${ApiNameCamel}.{AccountErrors, ApiSchemas}

  Module.register_attribute(__MODULE__, :field_types, persist: true)
  @field_types data: {:array, {:map, :string}}

  @doc false
  def __openapi__,
    do: %{
      index: %{responses: %{200 => %{type: "object", required: ["data"], properties: %{data: %{type: "array", items: ApiSchemas.invitation()}}}}},
      create: %{
        request: %{
          type: "object",
          properties: %{
            email: %{type: "string", format: "email", description: "Locks the invitation to this email; omit for an open invitation"},
            note: %{type: "string", maxLength: 500}
          }
        },
        responses: %{
          200 => %{
            type: "object",
            required: ["data"],
            properties: %{data: ApiSchemas.created_invitation()}
          }
        }
      },
      delete: %{responses: %{200 => ApiSchemas.status("withdrawn")}}
    }

  @doc "GET /api/invitations: lists invitations."
  @auth access: ["invitations"]
  def index(conn, _params), do: json(conn, ${ApiNameCamel}.ResponseBodies.data(Enum.map(Invitations.pending(), &${ApiNameCamel}.ResponseBodies.invitation/1)))

  @doc "POST /api/invitations: creates an invitation and emails its link."
  @auth access: ["invitations"]
  def create(conn, params) do
    case AccountInvitations.invite_to_register(params, by: conn.assigns.current_user) do
      {:ok, invitation} ->
        email_invitation(conn, invitation)
        json(conn, ${ApiNameCamel}.ResponseBodies.data(${ApiNameCamel}.ResponseBodies.created_invitation(invitation)))

      {:error, %Ecto.Changeset{} = changeset} ->
        conn |> put_status(:unprocessable_entity) |> json(ErrorBody.field_errors(changeset))

      error ->
        AccountErrors.fail(conn, error)
    end
  end

  @doc "DELETE /api/invitations/:id: revokes an invitation."
  @auth access: ["invitations"]
  def delete(conn, %{"id" => id}) do
    opts = Keyword.put(AdminChange.by(conn), :as, :inviter)

    case Invitation |> Repo.get!(id) |> AccountInvitations.withdraw(opts) do
      {:ok, _withdrawn} -> json(conn, ${ApiNameCamel}.ResponseBodies.status("withdrawn"))
      error -> AccountErrors.fail(conn, error)
    end
  end

  defp email_invitation(_conn, %Invitation{email: nil}), do: :ok

  defp email_invitation(conn, %Invitation{email: email, note: note, token: token}),
    do:
      UserNotifier.deliver_invitation(
        email,
        ${ApiNameCamel}.UIUrl.link(conn, "invite", token),
        conn.assigns.current_user.email,
        note
      )

end
`,
    },
    "add_auth_invitation_json_controller",
  );

const add_auth_setup_json_controller = async ({
  AppNameCamel: _AppNameCamel,
  AppDir,
  AppNameSnake,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) =>
  generateFile(
    {
      dir: join(
        AppDir || "",
        `${AppNameSnake}_${ApiNameSnake}/lib/${AppNameSnake}_${ApiNameSnake}/controllers`,
      ),
      filename: "setup_json_controller.ex",
      content: `defmodule ${ApiNameCamel}.SetupJSONController do
  @moduledoc """
  First-run setup: with the operator's setup code, creates the first user and account.

  ## Examples

      get("/setup", SetupJSONController, :show)
      post("/setup", SetupJSONController, :create)

  The schema is a local call: PhoenixSpec reads a zero-arity remote call as a schema field, ignoring @field_types.
  """
  use ${ApiNameCamel}, :controller
  use ImmSpecNSwag.DeclareAuth

  alias Ithibati.Identity.Instance

  alias ImmSpecNSwag.ImmErrorBody, as: ErrorBody

  Module.register_attribute(__MODULE__, :field_types, persist: true)
  @field_types needs_setup: :boolean

  @doc "Exchanges the operator code for a short-lived proof kept in the session."
  @auth :public
  def create(conn, %{"code" => code}) do
    case Instance.authorize_code(code) do
      {:ok, proof} ->
        conn |> put_session(:initial_claim_authorization, proof) |> json(${ApiNameCamel}.ResponseBodies.status("authorized"))

      {:error, reason} ->
        conn |> put_status(:unprocessable_entity) |> json(ErrorBody.error(reason))
    end
  end

  @doc "GET /auth/setup: answers whether the instance still needs its first account claimed."
  @auth :public
  def show(conn, _params), do: json(conn, ${ApiNameCamel}.ResponseBodies.needs_setup(needs_setup?()))

  defp needs_setup?, do: Instance.needs_setup?()
end
`,
    },
    "add_auth_setup_json_controller",
  );

const add_auth_setup_code_task = async ({
  AppDir,
  AppNameSnake,
  AppNameCamel,
  ApiNameSnake,
}: ApiAppData) =>
  generateFile(
    {
      dir: join(AppDir || "", `${AppNameSnake}_${ApiNameSnake}/lib/mix/tasks`),
      filename: "setup_code.ex",
      content: `defmodule Mix.Tasks.${AppNameCamel}Auth.SetupCode do
  @shortdoc "Prints a one-time operator code for claiming the first account"
  @moduledoc """
  Run again to rotate the code. Print it only to the operator's terminal.

  ## Examples

      mix ${AppNameSnake}_auth.setup_code
  """
  use Mix.Task

  alias Ithibati.Identity.Instance

  @requirements ["app.start"]

  @impl true
  def run(_args) do
    case Instance.issue_code() do
      {:ok, code} -> Mix.shell().info(code)
      {:error, reason} -> Mix.raise("No code issued: #{reason}")
    end
  end
end
`,
    },
    "add_auth_setup_code_task",
  );

const add_auth_credo = async ({ AppDir, AppNameSnake, ApiNameSnake }: ApiAppData) =>
  generateFile(
    {
      dir: join(AppDir || "", `${AppNameSnake}_${ApiNameSnake}`),
      filename: ".credo.exs",
      content: `%{
  configs: [
    %{
      name: "default",
      # config/ lets NoWaxConfiguration read wax_ settings.
      files: %{included: ["lib/", "test/", "../../config/"]},
      checks: %{
        extra: [
          {Ithibati.Credo.NoDirectTableAccess, []},
          {Ithibati.Credo.NoWaxConfiguration, []},
          {Ithibati.Credo.NoInternalCalls, []}
        ]
      }
    }
  ]
}
`,
    },
    "add_auth_credo",
  );

const add_auth_ithibati_helpers = async ({
  AppDir,
  AppNameSnake,
  AppNameCamel,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) =>
  generateFile(
    {
      dir: join(AppDir || "", `${AppNameSnake}_${ApiNameSnake}/test/support`),
      filename: "ithibati_helpers.ex",
      content: `defmodule ${ApiNameCamel}.IthibatiHelpers do
  @moduledoc """
  Test helpers: claims the instance the way the current initial_claim mode
  requires, and registers users with a unique email.

  ## Examples

      ${ApiNameCamel}.IthibatiHelpers.claim_instance!()
      user = ${ApiNameCamel}.IthibatiHelpers.register_user!()
  """
  alias Ecto.Multi
  alias Ithibati.Identity.Instance

  alias ${ApiNameCamel}.Accounts
  alias ${ApiNameCamel}.Accounts.User

  def claim_instance! do
    {:ok, %{account: owner}} =
      Multi.new()
      |> Multi.insert(:account, User.identifier_changeset(%User{}, %{"email" => "owner@example.com"}))
      |> Accounts.claim_first_account(operator_proof())
      |> ${AppNameCamel}.AuthRepo.transaction()

    owner
  end

  @doc "Registers a user with a unique email and the given password."
  def register_user!(password \\\\ "correct horse battery") do
    {:ok, user} =
      Accounts.register_user(%{
        email: "user#{System.unique_integer([:positive])}@example.com",
        password: password
      })

    user
  end

  defp operator_proof do
    with true <- Accounts.operator_claim?(),
         {:ok, code} <- Instance.issue_code(),
         {:ok, proof} <- Instance.authorize_code(code),
         do: proof,
         else: (_ -> nil)
  end
end
`,
    },
    "add_auth_ithibati_helpers",
  );

const add_auth_sessions_test = async ({
  AppDir,
  AppNameSnake,
  AppNameCamel,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) =>
  generateFile(
    {
      dir: join(
        AppDir || "",
        `${AppNameSnake}_${ApiNameSnake}/test/${AppNameSnake}_${ApiNameSnake}/ithibati`,
      ),
      filename: "sessions_test.exs",
      content: `defmodule ${ApiNameCamel}.Ithibati.SessionsTest do
  @moduledoc """
  Proving only a digest is stored needs the raw row.
  """
  use ${ApiNameCamel}.ConnCase, async: false

  alias Ecto.Adapters.SQL.Sandbox
  alias Ithibati.Web.Gate

  alias ${ApiNameCamel}.Accounts

  alias ${AppNameCamel}.AuthRepo, as: Repo

  @password "a valid long password"

  setup do
    :ok = Sandbox.checkout(Repo)
    email = "user#{System.unique_integer([:positive])}@example.com"
    {:ok, user} = Accounts.register_user(%{email: email, password: @password})
    {:ok, user: user}
  end

  defp log_in(user) do
    build_conn()
    |> post("/api/users/log_in", %{email: user.email, password: @password})
    |> Map.fetch!(:resp_cookies)
    |> Map.fetch!("_${AppNameSnake}_${ApiNameSnake}_refresh")
    |> Map.fetch!(:value)
    |> Base.url_encode64()
  end

  defp settings(token),
    do: build_conn() |> put_req_header("authorization", "Bearer " <> token) |> get("/api/users/settings")

  test "stores only a digest of the session token", %{user: user} do
    raw = user |> log_in() |> Base.url_decode64!()
    # credo:disable-for-next-line Ithibati.Credo.NoDirectTableAccess
    [stored] = Repo.all(Ithibati.Session)

    refute stored.token_hash == raw
    assert Accounts.get_user_by_session_token(raw).id == user.id
  end

  test "sign-out deletes the session row immediately", %{user: user} do
    token = log_in(user)
    assert settings(token).status == 200

    build_conn() |> put_req_header("authorization", "Bearer " <> token) |> delete("/api/users/log_out")

    # credo:disable-for-next-line Ithibati.Credo.NoDirectTableAccess
    assert Repo.all(Ithibati.Session) == []
    assert settings(token).status == 401
  end

  test "sign out everywhere revokes every session and disconnects sockets", %{user: user} do
    [first, second] = [log_in(user), log_in(user)]
    topic = second |> Base.url_decode64!() |> Gate.live_socket_id()
    ${ApiNameCamel}.Endpoint.subscribe(topic)

    build_conn() |> put_req_header("authorization", "Bearer " <> first) |> delete("/api/users/sessions")

    assert settings(first).status == 401
    assert settings(second).status == 401
    assert_receive %Phoenix.Socket.Broadcast{topic: ^topic, event: "disconnect"}
  end
end
`,
    },
    "add_auth_sessions_test",
  );

const add_auth_ceremony_test = async ({
  AppDir,
  AppNameSnake,
  AppNameCamel,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) =>
  generateFile(
    {
      dir: join(
        AppDir || "",
        `${AppNameSnake}_${ApiNameSnake}/test/${AppNameSnake}_${ApiNameSnake}/ithibati`,
      ),
      filename: "ceremony_test.exs",
      content: `defmodule ${ApiNameCamel}.Ithibati.CeremonyTest do
  use ${ApiNameCamel}.ConnCase, async: false

  alias Ecto.Adapters.SQL.Sandbox

  setup do
    :ok = Sandbox.checkout(${AppNameCamel}.AuthRepo)
    ${ApiNameCamel}.IthibatiHelpers.claim_instance!()
    :ok
  end

  test "registration challenge returns creation options for a valid email" do
    body =
      build_conn()
      |> post("/auth/registration/challenge", %{email: "New@Example.com"})
      |> json_response(200)

    assert body["rp"]["id"] == "localhost"
    assert body["user"]["name"] == "new@example.com"
    assert body["authenticatorSelection"]["residentKey"] == "required"
  end

  test "registration challenge refuses an invalid email" do
    assert %{"error" => "invalid_email"} =
             build_conn() |> post("/auth/registration/challenge", %{email: "nope"}) |> json_response(422)
  end

  test "registration without a challenge is refused" do
    assert %{"error" => "no_challenge"} =
             build_conn() |> post("/auth/registration", %{email: "a@b.co", credential: %{}}) |> json_response(422)
  end
end
`,
    },
    "add_auth_ceremony_test",
  );

const add_auth_passkey_management_test = async ({
  AppDir,
  AppNameSnake,
  AppNameCamel,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) =>
  generateFile(
    {
      dir: join(
        AppDir || "",
        `${AppNameSnake}_${ApiNameSnake}/test/${AppNameSnake}_${ApiNameSnake}/ithibati`,
      ),
      filename: "passkey_management_test.exs",
      content: `defmodule ${ApiNameCamel}.Ithibati.PasskeyManagementTest do
  use ${ApiNameCamel}.ConnCase, async: false

  alias Ecto.Adapters.SQL.Sandbox
  alias Ithibati.Identity.{Passkeys, Sessions}

  alias ${ApiNameCamel}.Accounts.User

  alias ${AppNameCamel}.AuthRepo, as: Repo

  setup do
    :ok = Sandbox.checkout(Repo)
  end

  defp user(attrs) do
    email = "user#{System.unique_integer([:positive])}@example.com"
    Repo.insert!(struct(User, Map.put(attrs, :email, email)))
  end

  defp key(user, label) do
    {:ok, key} = Passkeys.add_key(user, %{key_id: :crypto.strong_rand_bytes(16), public_key: "pk", label: label})
    key
  end

  defp api(user) do
    token = user |> Sessions.generate_session_token() |> Base.url_encode64()
    put_req_header(build_conn(), "authorization", "Bearer " <> token)
  end

  test "lists, renames and revokes passkeys" do
    user = user(%{})
    [laptop, _phone] = [key(user, "Laptop"), key(user, "Phone")]

    %{"data" => listed} = user |> api() |> get("/api/users/passkeys") |> json_response(200)
    assert listed |> Enum.map(& &1["label"]) |> Enum.sort() == ["Laptop", "Phone"]

    assert %{"data" => %{"label" => "Work laptop"}} =
             user |> api() |> put("/api/users/passkeys/#{laptop.id}", %{label: "Work laptop"}) |> json_response(200)

    user |> api() |> delete("/api/users/passkeys/#{laptop.id}") |> json_response(200)
    assert [%{label: "Phone"}] = Passkeys.list_keys(user)
  end

  test "a passkey-only account keeps its last passkey" do
    user = user(%{})
    only = key(user, "Only")

    assert %{"error" => "last_key"} =
             user |> api() |> delete("/api/users/passkeys/#{only.id}") |> json_response(422)
  end

  test "a password account may remove its last passkey" do
    user = user(%{hashed_password: "x"})
    only = key(user, "Only")

    user |> api() |> delete("/api/users/passkeys/#{only.id}") |> json_response(200)
  end

  test "another user's passkey is not found" do
    theirs = key(user(%{}), "Theirs")

    assert %{"error" => "not_found"} =
             user(%{}) |> api() |> delete("/api/users/passkeys/#{theirs.id}") |> json_response(422)
  end

  test "a signed-in user's registration challenge targets their account" do
    user = user(%{})
    body = user |> api() |> post("/auth/registration/challenge", %{}) |> json_response(200)
    assert body["user"]["name"] == user.email
  end
end
`,
    },
    "add_auth_passkey_management_test",
  );

const add_auth_recovery_codes_test = async ({
  AppDir,
  AppNameSnake,
  AppNameCamel,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) =>
  generateFile(
    {
      dir: join(
        AppDir || "",
        `${AppNameSnake}_${ApiNameSnake}/test/${AppNameSnake}_${ApiNameSnake}/ithibati`,
      ),
      filename: "recovery_codes_test.exs",
      content: `defmodule ${ApiNameCamel}.Ithibati.RecoveryCodesTest do
  use ${ApiNameCamel}.ConnCase, async: false

  alias Ecto.Adapters.SQL.Sandbox
  alias Ithibati.Identity.{RecoveryCodes, Sessions}

  alias ${ApiNameCamel}.Accounts.User

  alias ${AppNameCamel}.AuthRepo, as: Repo

  setup do
    :ok = Sandbox.checkout(Repo)
    {:ok, user: Repo.insert!(%User{email: "user#{System.unique_integer([:positive])}@example.com"})}
  end

  defp api(user) do
    token = user |> Sessions.generate_session_token() |> Base.url_encode64()
    put_req_header(build_conn(), "authorization", "Bearer " <> token)
  end

  defp recover(code), do: build_conn() |> post("/auth/recovery", %{code: code})

  test "regenerating returns a new batch and invalidates the old one", %{user: user} do
    [old | _] = RecoveryCodes.regenerate(user)
    %{"recovery_codes" => codes} = user |> api() |> post("/api/users/recovery_codes") |> json_response(200)

    assert length(codes) == 12
    assert %{"remaining" => 12} = user |> api() |> get("/api/users/recovery_codes") |> json_response(200)
    assert %{"error" => "invalid_code"} = old |> recover() |> json_response(422)
  end

  test "a recovery code signs in once with HttpOnly cookies", %{user: user} do
    [code | _] = RecoveryCodes.regenerate(user)

    conn = recover(code)
    %{"data" => %{"email" => email}} = signed_in_response(conn, 200)
    %{value: token} = conn.resp_cookies["_${AppNameSnake}_${ApiNameSnake}_refresh"]
    assert email == user.email
    assert Sessions.get_user_by_session_token(token).id == user.id
    assert %{"error" => "invalid_code"} = code |> recover() |> json_response(422)
  end

  test "spending the last code refills the batch", %{user: user} do
    codes = RecoveryCodes.regenerate(user)
    codes |> Enum.drop(-1) |> Enum.each(&(&1 |> recover() |> json_response(200)))

    %{"recovery_codes" => fresh} = codes |> List.last() |> recover() |> json_response(200)
    assert length(fresh) == 12
    assert RecoveryCodes.remaining(user) == 12
  end
end
`,
    },
    "add_auth_recovery_codes_test",
  );

const add_auth_invitations_test = async ({
  AppDir,
  AppNameSnake,
  AppNameCamel,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) =>
  generateFile(
    {
      dir: join(
        AppDir || "",
        `${AppNameSnake}_${ApiNameSnake}/test/${AppNameSnake}_${ApiNameSnake}/ithibati`,
      ),
      filename: "invitations_test.exs",
      content: `defmodule ${ApiNameCamel}.Ithibati.InvitationsTest do
  use ${ApiNameCamel}.ConnCase, async: false

  alias Ecto.Adapters.SQL.Sandbox
  alias Ecto.Multi
  alias Ithibati.Identity.{Invitations, Sessions}

  alias ${ApiNameCamel}.Accounts.{AccessTag, Invitation, User, UserAccess}

  alias ${AppNameCamel}.AuthRepo, as: Repo

  setup do
    :ok = Sandbox.checkout(Repo)
    Repo.insert!(%AccessTag{name: "invitations"}, on_conflict: :nothing)
    inviter = Repo.insert!(%User{email: "inviter#{System.unique_integer([:positive])}@example.com"})
    {:ok, inviter: inviter}
  end


  defp api(user) do
    token = user |> Sessions.generate_session_token() |> Base.url_encode64()
    put_req_header(build_conn(), "authorization", "Bearer " <> token)
  end

  defp grant(user), do: Repo.insert!(%UserAccess{user_id: user.id, tag_id: "invitations"})

  defp challenge(params), do: build_conn() |> post("/auth/registration/challenge", params)

  test "inviting requires the invitations access tag", %{inviter: inviter} do
    assert inviter |> api() |> post("/api/invitations", %{email: "x@example.com"}) |> response(403)
  end

  test "an addressed invitation locks registration to its email", %{inviter: inviter} do
    grant(inviter)

    %{"data" => %{"token" => token, "email" => "bob@example.com"}} =
      inviter |> api() |> post("/api/invitations", %{email: "Bob@Example.com"}) |> json_response(200)

    body = %{token: token, email: "someone-else@example.com"} |> challenge() |> json_response(200)
    assert body["user"]["name"] == "bob@example.com"
  end

  test "an open invitation lets the invitee pick an email", %{inviter: inviter} do
    grant(inviter)

    %{"data" => %{"token" => token, "email" => nil}} =
      inviter |> api() |> post("/api/invitations", %{note: "Grace"}) |> json_response(200)

    body = %{token: token, email: "grace@example.com"} |> challenge() |> json_response(200)
    assert body["user"]["name"] == "grace@example.com"
  end

  test "unknown and expired tokens are refused", %{inviter: inviter} do
    assert %{"error" => "invitation_unknown"} = %{token: "nope"} |> challenge() |> json_response(422)

    {:ok, invitation} =
      %Invitation{invited_by_id: inviter.id}
      |> Invitation.changeset(%{"email" => "late@example.com"})
      |> Repo.insert()

    invitation |> Ecto.Changeset.change(expires_at: DateTime.add(DateTime.utc_now(), -1, :day)) |> Repo.update!()
    assert %{"error" => "invitation_unknown"} = %{token: invitation.token} |> challenge() |> json_response(422)
  end

  test "an invitation is single-use", %{inviter: inviter} do
    {:ok, invitation} =
      %Invitation{invited_by_id: inviter.id}
      |> Invitation.changeset(%{"email" => "once@example.com"})
      |> Repo.insert()

    {:ok, _} =
      Multi.new()
      |> Multi.insert(:account, User.identifier_changeset(%User{}, %{"email" => "once@example.com"}))
      |> Invitations.accept(invitation)
      |> Repo.transaction()

    assert Invitations.fetch(invitation.token) == nil
    assert %{"error" => "invitation_unknown"} = %{token: invitation.token} |> challenge() |> json_response(422)
  end

  test "listing and withdrawing pending invitations", %{inviter: inviter} do
    grant(inviter)
    %{"data" => %{"id" => id}} = inviter |> api() |> post("/api/invitations", %{note: "x"}) |> json_response(200)

    assert %{"data" => [%{"id" => ^id}]} = inviter |> api() |> get("/api/invitations") |> json_response(200)
    inviter |> api() |> delete("/api/invitations/#{id}") |> json_response(200)
    assert %{"data" => []} = inviter |> api() |> get("/api/invitations") |> json_response(200)
  end
end
`,
    },
    "add_auth_invitations_test",
  );

const add_auth_operator_guard_test = async ({
  AppDir,
  AppNameSnake,
  AppNameCamel,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) =>
  generateFile(
    {
      dir: join(
        AppDir || "",
        `${AppNameSnake}_${ApiNameSnake}/test/${AppNameSnake}_${ApiNameSnake}/ithibati`,
      ),
      filename: "operator_guard_test.exs",
      content: `defmodule ${ApiNameCamel}.Ithibati.OperatorGuardTest do
  @moduledoc """
  Prod's setting; dev, docker and test leave the first claim open.
  """
  use ${ApiNameCamel}.ConnCase, async: false

  alias Ecto.Adapters.SQL.Sandbox
  alias Ithibati.Identity.Instance

  setup do
    :ok = Sandbox.checkout(${AppNameCamel}.AuthRepo)
    Application.put_env(:ithibati, :initial_claim, :operator_code)
    on_exit(fn -> Application.delete_env(:ithibati, :initial_claim) end)
  end

  defp challenge(conn), do: post(conn, "/auth/registration/challenge", %{email: "admin@example.com"})

  test "an unclaimed instance refuses passkey sign-up without the operator code" do
    assert %{"needs_setup" => true} = build_conn() |> get("/auth/setup") |> json_response(200)
    assert %{"error" => "setup_authorization_required"} = build_conn() |> challenge() |> json_response(422)
  end

  test "a wrong operator code is refused" do
    {:ok, _code} = Instance.issue_code()

    assert %{"error" => "invalid_setup_code"} =
             build_conn() |> post("/auth/setup", %{code: "wrong"}) |> json_response(422)
  end

  test "the operator code authorizes the first passkey sign-up" do
    {:ok, code} = Instance.issue_code()
    conn = build_conn() |> post("/auth/setup", %{code: code})
    assert %{"status" => "authorized"} = json_response(conn, 200)

    body = conn |> recycle() |> challenge() |> json_response(200)
    assert body["user"]["name"] == "admin@example.com"
  end

  test "in open mode the first sign-up of any kind claims the instance as admin" do
    Application.delete_env(:ithibati, :initial_claim)
    assert build_conn() |> challenge() |> json_response(200)

    {:ok, first} = ${ApiNameCamel}.Accounts.register_user(%{email: "first@example.com", password: "a valid long password"})
    {:ok, second} = ${ApiNameCamel}.Accounts.register_user(%{email: "second@example.com", password: "a valid long password"})

    refute Instance.needs_setup?()
    assert ${AppNameCamel}.AuthRepo.get_by(${ApiNameCamel}.Accounts.UserAccess, user_id: first.id, tag_id: "invitations")
    refute ${AppNameCamel}.AuthRepo.get_by(${ApiNameCamel}.Accounts.UserAccess, user_id: second.id, tag_id: "invitations")
  end

  test "once claimed, no code can be issued and registration is open" do
    ${ApiNameCamel}.IthibatiHelpers.claim_instance!()

    assert {:error, :already_claimed} = Instance.issue_code()
    assert %{"needs_setup" => false} = build_conn() |> get("/auth/setup") |> json_response(200)
    assert build_conn() |> challenge() |> json_response(200)
  end
end
`,
    },
    "add_auth_operator_guard_test",
  );

const add_auth_browser_test = async ({ WebDir, AppNameCamel, ApiNameCamel }: ApiAppData) =>
  generateFile(
    {
      dir: join(WebDir || "", `test/browser`),
      filename: "passkeys_test.exs",
      content: `defmodule ${AppNameCamel}Web.Browser.PasskeysTest do
  @moduledoc """
  Profile sections live in the profile modal's left navigation; groups expand first.

  evaluate/3 hands the page's value to a callback in this process.

  The page's authenticator forgets the first key, so a second device enrolls the next.

  The TOTP enable step's period is spent only for sign-in, so the current code still works.

  The Playwright server gets a free port, so another project's cannot collide with it. Closing
  the port does not stop node on Windows, so its process tree is killed. Tests wait for it to listen
  before connecting.

  Run with: BROWSER_TESTS=1 mix test --only e2e
  """
  use PhoenixTest.Playwright.Case, async: false

  import Ithibati.Testing.Passkeys

  alias Ecto.Adapters.SQL.Sandbox
  alias Ithibati.Identity.Passkeys

  alias ${ApiNameCamel}.Accounts.{User, UserAccess}

  alias ${AppNameCamel}.AuthRepo

  @moduletag :e2e

  setup do
    :ok = Sandbox.checkout(AuthRepo)
    Sandbox.mode(AuthRepo, {:shared, self()})
  end

  defp menu(conn, item),
    do: conn |> click(".ant-avatar") |> click(".ant-dropdown-menu-item", item)

  defp account(conn, section, group \\\\ nil) do
    conn = menu(conn, "Profile")
    conn = if group, do: click(conn, ".account-nav .ant-menu-submenu-title", group), else: conn
    click(conn, ".account-nav .ant-menu-item", section)
  end

  defp register(conn, email) do
    conn
    |> menu("Register")
    |> type("#register_email", email)
    |> click_button("Register with a passkey")
    |> assert_has("[data-testid=recovery-codes]")
  end

  defp close_codes(conn),
    do: conn |> click_button("I've saved them") |> refute_has("[data-testid=recovery-codes]")

  defp value(conn, js) do
    evaluate(conn, js, &send(self(), {:value, &1}))
    assert_receive {:value, value}
    value
  end

  defp codes(conn),
    do:
      conn
      |> value("document.querySelector('[data-testid=recovery-codes]').innerText")
      |> String.split()

  defp signed_in_as(conn, email),
    do: conn |> click(".ant-avatar") |> assert_has(".ant-dropdown-menu-item", text: email)

  defp sign_out(conn),
    do:
      conn
      |> click(".ant-dropdown-menu-item", "Sign Out")
      |> refute_has(".ant-dropdown-menu-item", text: "Sign Out")

  defp user(email), do: AuthRepo.get_by!(User, email: email)

  test "the first account claims the instance with a passkey, signs out and back in", %{
    conn: conn
  } do
    conn = conn |> virtual_authenticator() |> visit("/") |> register("admin@example.com")

    assert length(codes(conn)) == 12
    assert length(credentials(conn)) == 1

    assert AuthRepo.get_by(UserAccess,
             user_id: user("admin@example.com").id,
             tag_id: "invitations"
           )

    conn
    |> close_codes()
    |> signed_in_as("admin@example.com")
    |> sign_out()
    |> menu("Sign In")
    |> click_button("Sign in with a passkey")
    |> signed_in_as("admin@example.com")
  end

  test "a recovery code signs in when the passkey is gone", %{conn: conn} do
    conn = conn |> virtual_authenticator() |> visit("/") |> register("lost@example.com")
    [code | _] = codes(conn)

    conn
    |> close_codes()
    |> signed_in_as("lost@example.com")
    |> sign_out()
    |> forget_credentials()
    |> menu("Sign In")
    |> click("a", "Recover account")
    |> type("input.recovery-code-input, .recovery-code-input input", code)
    |> click_button("Use code")
    |> signed_in_as("lost@example.com")
  end

  test "a second passkey is enrolled, renamed in the list and revoked", %{conn: conn} do
    conn = conn |> virtual_authenticator() |> visit("/") |> register("multi@example.com")

    conn
    |> close_codes()
    |> account("Passkeys")
    |> assert_has(".ant-list-item", count: 1)
    |> forget_credentials()
    |> click_button("Add a passkey")
    |> assert_has(".ant-list-item", count: 2)

    assert [_, _] = Passkeys.list_keys(user("multi@example.com"))

    conn
    |> click(".ant-list-item:first-child button", "Remove")
    |> assert_has(".ant-list-item", count: 1)

    assert [_] = Passkeys.list_keys(user("multi@example.com"))
  end

  test "an invitation link registers the invited email", %{conn: conn} do
    conn = conn |> virtual_authenticator() |> visit("/") |> register("host@example.com")

    link =
      conn
      |> close_codes()
      |> account("Manage invitations", "Invitations")
      |> type("input#email", "guest@example.com")
      |> click_button("Create invitation")
      |> assert_has("[data-testid=invite-link]")
      |> value("document.querySelector('[data-testid=invite-link]').innerText.trim()")

    conn
    |> visit("/")
    |> menu("Sign Out")
    |> forget_credentials()
    |> visit(URI.parse(link) |> then(&"#{&1.path}?#{&1.query}"))
    |> type("#register_email", "someone-else@example.com")
    |> click_button("Register with a passkey")
    |> assert_has("[data-testid=recovery-codes]")

    assert user("guest@example.com")
    refute AuthRepo.get_by(User, email: "someone-else@example.com")
  end

  test "password sign-up shows recovery codes, then an authenticator app guards sign in", %{conn: conn} do
    conn =
      conn
      |> visit("/")
      |> menu("Register")
      |> type("#register_email", "totp@example.com")
      |> type("#register_password", "a long enough password")
      |> type("#register_password_confirmation", "a long enough password")
      |> click_button("button[type=submit]", "Register")
      |> assert_has("[data-testid=recovery-codes]")

    assert length(codes(conn)) == 12

    conn =
      conn
      |> close_codes()
      |> account("Authenticator app")
      |> click_button("Set up authenticator app")
      |> assert_has("[data-testid=totp-secret] code")

    secret = conn |> value("document.querySelector('[data-testid=totp-secret] code').innerText") |> Base.decode32!(padding: false)

    conn
    |> type("input[placeholder='123456']", NimbleTOTP.verification_code(secret))
    |> click_button("Verify")
    |> assert_has("button", text: "Remove authenticator app")
    |> click(".account-nav .ant-menu-item", "Two-factor")
    |> click("[data-testid=two-factor-toggle]")
    |> assert_has("[data-testid=two-factor-toggle].ant-switch-checked")

    conn
    |> visit("/")
    |> menu("Sign Out")
    |> menu("Sign In")
    |> type("#login_email", "totp@example.com")
    |> type("#login_password", "a long enough password")
    |> click_button("button[type=submit]", "Sign In")
    |> assert_has(".auth-modal-title", text: "Two-factor verification")
    |> type("input[placeholder='123456']", NimbleTOTP.verification_code(secret))
    |> click_button("Verify")
    |> signed_in_as("totp@example.com")
  end
end
`,
    },
    "add_auth_browser_test",
  );

const add_auth_web_test_helper = async ({ WebDir, AppNameCamel }: ApiAppData) =>
  generateFile(
    {
      dir: join(WebDir || "", `test`),
      filename: "test_helper.exs",
      content: `browser_tests? = System.get_env("BROWSER_TESTS") == "1"

ExUnit.start(exclude: [:cluster, :db | if(browser_tests?, do: [], else: [:e2e])])

if :db in ExUnit.configuration()[:include] do
  Ecto.Adapters.SQL.Sandbox.mode(${AppNameCamel}.Repo, :manual)
end

if browser_tests? do
  {:ok, socket} = :gen_tcp.listen(0, ip: {127, 0, 0, 1})
  {:ok, port} = :inet.port(socket)
  :gen_tcp.close(socket)

  cli = Path.expand("../../node_modules/playwright/cli.js", __DIR__)
  args = [cli, "run-server", "--port", "#{port}", "--host", "127.0.0.1"]
  server = Port.open({:spawn_executable, System.find_executable("node")}, [:binary, args: args])
  {:os_pid, os_pid} = Port.info(server, :os_pid)

  ExUnit.after_suite(fn _ ->
    case :os.type() do
      {:win32, _} -> System.cmd("taskkill", ["/PID", "#{os_pid}", "/T", "/F"])
      _ -> System.cmd("kill", ["#{os_pid}"])
    end
  end)

  Stream.repeatedly(fn -> Process.sleep(200) && :gen_tcp.connect(~c"127.0.0.1", port, []) end)
  |> Stream.take(50)
  |> Enum.find(&match?({:ok, _}, &1))

  playwright = Application.get_env(:phoenix_test, :playwright, [])
  Application.put_env(:phoenix_test, :playwright, Keyword.put(playwright, :ws_endpoint, "ws://127.0.0.1:#{port}/"))
  Application.put_env(:phoenix_test, :base_url, ${AppNameCamel}Web.Endpoint.url())
  {:ok, _} = PhoenixTest.Playwright.Supervisor.start_link()
end
`,
    },
    "add_auth_web_test_helper",
  );

const add_auth_passkey_requests = async ({ LibDir, AppNameSnake, ApiNameSnake }: ApiAppData) =>
  generateFile(
    {
      dir: join(LibDir || "", `lib/typescript/requests`),
      filename: "Passkeys.tsx",
      content: `/**
 * Requests for passkeys (registering, signing in, listing, renaming, removing), recovery codes
 * and invitations, through Ithibati's browser ceremonies.
 *
 * @module requests/Passkeys
 * @example
 * \`\`\`ts
 * import { registerPasskey, listPasskeys } from "@requests/Passkeys";
 * await registerPasskey(dispatch);
 * \`\`\`
 */
import type { Dispatch } from "redux";
import { register, authenticate } from "ithibati";
import { setUserdata } from "../state/User";
import { authAPI } from "./User";

/** Ceremonies keep their challenge in the auth app's session cookie, which authAPI sends. */
const post = (path: string, body: object, dispatch?: Dispatch) =>
  authAPI(
    {
      name: \`auth/\${path}\`,
      route: \`auth/\${path}\`,
      options: { method: "POST", body: JSON.stringify(body) },
    },
    dispatch,
  );

const api = (
  path: string,
  method = "GET",
  body?: object,
  dispatch?: Dispatch,
) =>
  authAPI(
    {
      name: \`\${method} \${path}\`,
      route: \`api/\${path}\`,
      options: { method, ...(body ? { body: JSON.stringify(body) } : {}) },
    },
    dispatch,
  );

const signedIn = (dispatch: Dispatch) => (res: any) => {
  if (res.data) dispatch(setUserdata(res.data));
  return res as { recovery_codes?: string[]; [key: string]: any };
};

/** An invitation token, when present, binds or approves the email server-side. */
const registerPasskey = (
  email: string,
  dispatch: Dispatch,
  token?: string | null,
) =>
  post(
    "registration/challenge",
    { email, ...(token ? { token } : {}) },
    dispatch,
  )
    .then(register)
    .then((credential) =>
      post(
        "registration",
        { email, credential, ...(token ? { token } : {}) },
        dispatch,
      ),
    )
    .then(signedIn(dispatch));

const signInWithPasskey = (dispatch: Dispatch) =>
  post("authentication/challenge", {}, dispatch)
    .then(authenticate)
    .then((credential) => post("authentication", { credential }, dispatch))
    .then(signedIn(dispatch));

type Passkey = {
  id: string;
  label: string;
  last_used_at: string | null;
  inserted_at: string;
};

/** Signed in: the bearer token makes the server enroll on the current account. */
const addPasskey = (label: string) =>
  post("registration/challenge", {})
    .then(register)
    .then((credential) => post("registration", { label, credential }));

const listPasskeys = (): Promise<Passkey[]> =>
  api("users/passkeys").then((res) => res.data);
const renamePasskey = (id: string, label: string) =>
  api(\`users/passkeys/\${id}\`, "PUT", { label });
const deletePasskey = (id: string) => api(\`users/passkeys/\${id}\`, "DELETE");

/** Signs in with a single-use code; the last code returns a fresh batch. */
const recoverWithCode = (code: string, dispatch: Dispatch) =>
  post("recovery", { code }, dispatch).then(signedIn(dispatch));

const remainingRecoveryCodes = (): Promise<number> =>
  api("users/recovery_codes").then((res) => res.remaining);
const regenerateRecoveryCodes = (): Promise<string[]> =>
  api("users/recovery_codes", "POST").then((res) => res.recovery_codes);

type Invitation = {
  id: string;
  email: string | null;
  note: string | null;
  expires_at: string;
  token?: string;
};

const listInvitations = (): Promise<Invitation[]> =>
  api("invitations").then((res) => res.data);
const createInvitation = (attrs: {
  email?: string;
  note?: string;
}): Promise<Invitation> =>
  api("invitations", "POST", attrs).then((res) => res.data);
const withdrawInvitation = (id: string) => api(\`invitations/\${id}\`, "DELETE");
const inviteLink = (token: string) =>
  \`\${window.location.origin}/?invite=\${token}\`;

/** The operator code from \`mix ${AppNameSnake}_${ApiNameSnake}.setup_code\` unlocks the first sign-up. */
const authorizeSetup = (code: string) => post("setup", { code });

export {
  api,
  signedIn,
  authorizeSetup,
  listInvitations,
  createInvitation,
  withdrawInvitation,
  inviteLink,
  recoverWithCode,
  remainingRecoveryCodes,
  regenerateRecoveryCodes,
  registerPasskey,
  signInWithPasskey,
  addPasskey,
  listPasskeys,
  renamePasskey,
  deletePasskey,
};
export type { Passkey, Invitation };
`,
    },
    "add_auth_passkey_requests",
  );

const add_auth_ithibati_types = async ({ LibDir }: ApiAppData) =>
  generateFile(
    {
      dir: join(LibDir || "", `lib/typescript/requests`),
      filename: "ithibati.d.ts",
      content: `declare module "ithibati" {
  export function register(options: unknown): Promise<unknown>;
  export function authenticate(options: unknown): Promise<unknown>;
}
`,
    },
    "add_auth_ithibati_types",
  );

const add_auth_recovery_codes = async ({ LibDir }: ApiAppData) =>
  generateFile(
    {
      dir: join(LibDir || "", `lib/typescript/components/auth`),
      filename: "RecoveryCodes.tsx",
      content: `/**
 * Shows a new batch of recovery codes once, with copy and download.
 *
 * @module components/auth/RecoveryCodes
 * @example
 * \`\`\`tsx
 * import { showRecoveryCodes, RecoveryCodeList } from "./RecoveryCodes";
 * showRecoveryCodes(codes);
 * <RecoveryCodeList codes={codes} />;
 * \`\`\`
 */
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { Button, Space, Typography, message } from "antd";
import { CopyOutlined, DownloadOutlined } from "@ant-design/icons";
import { AuthModal } from "./AuthModal";

const download = (codes: string[]) => {
  const url = URL.createObjectURL(new Blob([codes.join("\\n") + "\\n"], { type: "text/plain" })),
    link = Object.assign(document.createElement("a"), {
      href: url,
      download: "recovery-codes.txt",
    });
  link.click();
  URL.revokeObjectURL(url);
};

const copy = (codes: string[]) =>
  navigator.clipboard
    .writeText(codes.join("\\n"))
    .then(() => message.success("Recovery codes copied"));

/** Codes in a two-column grid of tiles, with copy and download */
export const RecoveryCodeList = ({ codes }: { codes: string[] }) => (
  <div className="recovery-codes">
    <ol className="recovery-codes-grid" data-testid="recovery-codes">
      {codes.map((code) => (
        <li
          key={code}
          title="Click to copy this code"
          onClick={() =>
            navigator.clipboard
              .writeText(code)
              .then(() => message.success("Code copied"))
          }
        >
          {code}
        </li>
      ))}
    </ol>
    <Space wrap>
      <Button icon={<CopyOutlined />} onClick={() => copy(codes)}>
        Copy
      </Button>
      <Button icon={<DownloadOutlined />} onClick={() => download(codes)}>
        Download
      </Button>
    </Space>
  </div>
);

const RecoveryCodesModal = ({
  codes,
  onClose,
}: {
  codes: string[];
  onClose: () => void;
}) => {
  const [open, setOpen] = useState(true),
    close = () => {
      setOpen(false);
      onClose();
    };

  return (
    <AuthModal title="Recovery codes" visible={open} onCancel={close}>
      <Typography.Paragraph type="secondary">
        Each code signs you in once if you lose your passkeys or password. They
        won't be shown again; you can make new ones under Account → Security →
        Recovery codes.
      </Typography.Paragraph>
      <RecoveryCodeList codes={codes} />
      <Button
        type="primary"
        block
        onClick={close}
        className="recovery-codes-done"
      >
        I've saved them
      </Button>
    </AuthModal>
  );
};

/**
 * Codes are only ever shown once, right after they are issued. Rendered in its own root
 * so callers can show it from a request callback, with the same theme as the auth modals.
 */
export const showRecoveryCodes = (codes?: string[]) => {
  if (!codes?.length) return;
  const host = document.body.appendChild(document.createElement("div")),
    root = createRoot(host),
    /** Unmount after the close animation */
    onClose = () =>
      setTimeout(() => {
        root.unmount();
        host.remove();
      }, 300);
  root.render(<RecoveryCodesModal codes={codes} onClose={onClose} />);
};
`,
    },
    "add_auth_recovery_codes",
  );

export {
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
  add_auth_recovery_codes,
};
