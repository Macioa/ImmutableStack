/**
 * Writes invitations into an account, and the member limit that new members go by.
 *
 * @module generators/add_auth/add_auth_account_invitations
 * @example
 * ```ts
 * import { add_auth_account_invitations } from "@/generators/add_auth/add_auth_account_invitations";
 * await add_auth_account_invitations(apiAppData);
 * ```
 */
import { join } from "@/utils/path";
import { generateFile } from "..";
import { ApiAppData } from "../add_api";

const member_limit = ({
  ApiNameCamel,
  AppNameSnake,
  ApiNameSnake,
}: ApiAppData) => `defmodule ${ApiNameCamel}.Accounts.MemberLimit do
  @moduledoc """
  Asks whether an account has room for more people. This app sells nothing, so the answer
  comes from the app that does, named in config:

      config :${AppNameSnake}_${ApiNameSnake}, :member_limit, {BillingWeb.Payments.Limits, :allow_member}

  The function takes the account's id and the user's id, or nil for someone not registered yet, or
  the ids of everyone in an account that moves beneath it. It answers :ok or {:error, reason}.
  Without the setting, or in a release without that app, there is no limit.

  ## Examples

      ${ApiNameCamel}.Accounts.MemberLimit.allow(account.id, user.id)
      # => :ok or {:error, :member_limit}
  """

  @doc "Answers :ok, or {:error, :member_limit} when the account is full"
  @spec allow(Ecto.UUID.t(), Ecto.UUID.t() | nil | [Ecto.UUID.t()]) :: :ok | {:error, atom()}
  def allow(account_id, user_id) do
    case Application.get_env(:${AppNameSnake}_${ApiNameSnake}, :member_limit) do
      nil -> :ok
      {module, function} -> ask(Code.ensure_loaded?(module), module, function, [account_id, user_id])
    end
  end

  defp ask(true, module, function, args), do: apply(module, function, args)
  defp ask(false, _module, _function, _args), do: :ok
end
`;

const account_invitations = ({
  ApiNameCamel,
  AppNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.Accounts.AccountInvitations do
  @moduledoc """
  Invitations into an account. A new user who registers with one becomes a member in the same
  transaction, so nobody is left registered but outside. Someone who already has a user joins
  with the same link once signed in.

  An invitation without an account only lets its holder register. One for the email of someone who
  has a user already lets only them join.

  ## Examples

      {:ok, invitation} =
        AccountInvitations.invite(account, %{"email" => "ada@example.com"}, by: admin, reason: "New hire")

      {:ok, _member} = AccountInvitations.join(user, invitation.token)

  Joining asks \`${ApiNameCamel}.Accounts.MemberLimit\`. An account that is full or disabled refuses the
  invitee, whose invitation stays usable.

  Inviting into an account needs a reason, kept as the invitation's note: it is in the email, and it
  is why the log says they were added once they join.
  """
  import Ecto.Query

  alias Ecto.Multi
  alias Ithibati.Identity.Invitations

  alias ${ApiNameCamel}.Accounts

  alias ${ApiNameCamel}.Accounts.{
    Account,
    AccountMember,
    AdminLog,
    Invitation,
    MemberLimit,
    NoticeMailer,
    PlainText,
    User
  }

  alias Ecto.Changeset

  alias ${AppNameCamel}.AuthRepo, as: Repo

  @doc "The account's invitations nobody has accepted yet, newest first"
  def pending(account_id) do
    from(i in Invitations.pending_query(),
      where: i.account_id == ^account_id,
      order_by: [desc: i.inserted_at]
    )
    |> Repo.all()
  end

  @doc """
  Invites someone into the account: only that email when given, else whoever has the link. Takes the
  options of \`${ApiNameCamel}.Accounts.AdminLog.record/3\`.
  """
  def invite(%Account{} = account, attrs, opts) do
    opts =
      Keyword.merge(opts,
        account: account,
        target_email: attrs["email"],
        reason_needed: :always
      )

    AdminLog.record(:invitation_sent, opts, fn _rows ->
      insert(account, opts[:by], Map.put(attrs, "note", opts[:reason]))
    end)
  end

  @doc "Invites someone to register, without an account to join. The note is the reason, and optional."
  def invite_to_register(attrs, opts) do
    opts =
      Keyword.merge(opts, as: :inviter, target_email: attrs["email"], reason: attrs["note"])

    AdminLog.record(:invitation_sent, opts, fn _rows ->
      %Invitation{invited_by_id: opts[:by].id}
      |> Invitation.changeset(attrs, addressed: Map.has_key?(attrs, "email"))
      |> Repo.insert()
    end)
  end

  @doc """
  Withdraws an invitation and sends a fresh one to the same address, into the same account. When no
  fresh one can be made the old one stays. One into an account needs a reason, unless it has a note.
  """
  def replace(%Invitation{email: nil}, _opts), do: {:error, :no_email}

  def replace(%Invitation{email: email, note: note} = old, opts) do
    %{account: account} = Repo.preload(old, :account)
    reason = if blank?(opts[:reason]), do: note, else: opts[:reason]

    opts =
      Keyword.merge(opts,
        account: account,
        target_email: email,
        reason: reason,
        reason_needed: if(account, do: :always, else: :never)
      )

    AdminLog.record(:invitation_resent, opts, fn _rows ->
      with {:ok, _withdrawn} <- Invitations.withdraw(old),
           do: insert(account, opts[:by], %{"email" => email, "note" => reason})
    end)
  end

  defp blank?(text), do: PlainText.clean(text || "") == ""

  defp insert(nil, inviter, attrs) do
    %Invitation{invited_by_id: inviter.id}
    |> Invitation.changeset(attrs, addressed: true)
    |> Repo.insert()
  end

  defp insert(%Account{id: id}, inviter, attrs) do
    user = user_of(attrs["email"])

    with :ok <- outside(id, user),
         :ok <- MemberLimit.allow(id, user && user.id) do
      %Invitation{account_id: id, invited_by_id: inviter.id}
      |> addressed(user, attrs)
      |> Repo.insert()
    end
  end

  defp user_of(email) when is_binary(email),
    do: email |> String.trim() |> Accounts.get_user_by_email()

  defp user_of(_no_email), do: nil

  defp outside(_id, nil), do: :ok

  defp outside(id, user),
    do: if(Accounts.direct_member?(id, user), do: {:error, :already_member}, else: :ok)

  defp addressed(invitation, nil, attrs),
    do: Invitation.changeset(invitation, attrs, addressed: attrs["email"] not in [nil, ""])

  # Addressing one casts the email of someone who has yet to register, and refuses any other
  defp addressed(invitation, %User{email: email}, attrs) do
    invitation
    |> Invitation.changeset(attrs, addressed: false)
    |> Changeset.put_change(:email, email)
  end

  @doc "Takes back one of the account's invitations"
  def withdraw(account_id, id, opts) do
    case Repo.get_by(Invitation, id: id, account_id: account_id) do
      nil -> {:error, :not_found}
      invitation -> withdraw(invitation, opts)
    end
  end

  @doc "Takes back an invitation nobody accepted yet. Nobody belongs anywhere because of it, so no reason is needed."
  def withdraw(%Invitation{email: email} = invitation, opts) do
    %{account: account} = Repo.preload(invitation, :account)
    opts = Keyword.merge(opts, account: account, target_email: email)
    AdminLog.record(:invitation_withdrawn, opts, fn _rows -> Invitations.withdraw(invitation) end)
  end

  @doc "Appends accepting the token to a multi whose :account step is the user. Without a token it adds nothing"
  def accept(multi, nil), do: multi

  def accept(multi, token) do
    case Invitations.fetch(token) do
      nil -> Multi.error(multi, :invitation, :invalid_invitation)
      invitation -> multi |> Invitations.accept(invitation) |> Multi.run(:member, &add_member/2)
    end
  end

  defp add_member(_repo, %{invitation: %{account_id: nil}}), do: {:ok, nil}

  defp add_member(_repo, %{account: user, invitation: %{account_id: account_id} = invitation}) do
    with :ok <- open(account_id),
         :ok <- outside(account_id, user),
         {:ok, member} <- Accounts.admit_member(account_id, user) do
      log_joined(member, user, invitation)
      {:ok, member}
    end
  end

  defp log_joined(%{account_id: id, role: role}, user, %{note: note, invited_by_id: inviter_id}) do
    inviter = Accounts.find_user(inviter_id)

    AdminLog.insert(:member_added,
      by: inviter,
      as: :inviter,
      account: Repo.get!(Account, id),
      target: user,
      people: List.delete([user.id], inviter_id),
      reason: if(blank?(note), do: invited_by(inviter), else: note),
      details: %{role: role}
    )
  end

  defp invited_by(nil), do: "Joined with an invitation"
  defp invited_by(%User{email: email}), do: "Invited by #{email}"

  defp open(account_id) do
    if Accounts.account_disabled?(account_id), do: {:error, :invalid_invitation}, else: :ok
  end

  @doc "Announces the member a finished transaction added, if it added one"
  def announce(%{member: %AccountMember{account_id: id}}) do
    Accounts.announce_members([id])
    NoticeMailer.wake()
  end

  def announce(_changes), do: :ok

  @doc "Joins a signed-in user to the account they were invited to"
  def join(%User{} = user, token) do
    Multi.new()
    |> Multi.put(:account, user)
    |> accept(token)
    |> Multi.run(:joined, fn _repo, changes -> joined(changes) end)
    |> Repo.transaction()
    |> case do
      {:ok, changes} ->
        announce(changes)
        {:ok, changes.member}

      {:error, _step, reason, _changes} ->
        {:error, reason}
    end
  end

  defp joined(%{member: %AccountMember{} = member}), do: {:ok, member}
  defp joined(_changes), do: {:error, :not_an_account_invitation}
end
`;

const account_invitation_json_controller = ({
  ApiNameCamel,
  AppNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.AccountInvitationJSONController do
  @moduledoc """
  Invitations into one account, for its admins, and joining with one.

  ## Examples

      get("/accounts/:id/invitations", AccountInvitationJSONController, :index)
      post("/accounts/:id/invitations", AccountInvitationJSONController, :create)
      delete("/accounts/:id/invitations/:invitation_id", AccountInvitationJSONController, :delete)
      post("/accounts/join", AccountInvitationJSONController, :join)

  With an email the invitation is locked to it, and emailed to them, whether or not they have a
  user already. Without one, anyone with the link can join.

  The bodies are built inline and declared in __openapi__/0 for mix swagger.update.
  """
  use ${ApiNameCamel}, :controller
  use ImmSpecNSwag.DeclareAuth

  import ${ApiNameCamel}.AccountErrors, only: [fail: 2]

  alias ${ApiNameCamel}.{Accounts, AdminChange, ApiSchemas, ResponseBodies}
  alias ${ApiNameCamel}.Accounts.{Account, AccountInvitations, Invitation, UserNotifier}
  alias ${ApiNameCamel}.Plugs.RequireAccess

  alias ${AppNameCamel}.AuthRepo, as: Repo

  action_fallback(${ApiNameCamel}.FallbackController)

  plug(
    RequireAccess,
    [tag: :account_admin, through: [account: :id]]
    when action in [:index, :create, :delete]
  )

  @doc false
  def __openapi__,
    do: %{
      index: %{
        responses: %{200 => ApiSchemas.data(%{type: "array", items: ApiSchemas.invitation()})}
      },
      create: %{
        request:
          AdminChange.body(~w(reason), %{
            email: %{
              type: "string",
              format: "email",
              description: "Locks the invitation to this email; omit for an open invitation"
            }
          }),
        responses: %{201 => ApiSchemas.data(ApiSchemas.created_invitation())}
      },
      delete: %{request: AdminChange.body(), responses: %{204 => %{description: "The invitation is withdrawn"}}},
      join: %{
        request: ApiSchemas.body(~w(token), %{token: %{type: "string"}}),
        responses: %{200 => ApiSchemas.data(ApiSchemas.account())}
      }
    }

  @doc "GET /api/accounts/:id/invitations: the invitations nobody has accepted yet."
  @auth access: [tag: :account_admin], owner: [account: :id]
  def index(conn, %{"id" => id}) do
    invitations = id |> AccountInvitations.pending() |> Enum.map(&ResponseBodies.invitation/1)
    json(conn, ResponseBodies.data(invitations))
  end

  @doc "POST /api/accounts/:id/invitations: invites someone, and emails them the link when an email is given."
  @auth access: [tag: :account_admin], owner: [account: :id]
  def create(conn, %{"id" => id} = params) do
    account = Repo.get!(Account, id)

    case AccountInvitations.invite(account, Map.take(params, ~w(email)), AdminChange.by(conn)) do
      {:ok, invitation} ->
        email_invitation(conn, invitation, account)

        conn
        |> put_status(:created)
        |> json(ResponseBodies.data(ResponseBodies.created_invitation(invitation)))

      error ->
        fail(conn, error)
    end
  end

  @doc "DELETE /api/accounts/:id/invitations/:invitation_id: withdraws an invitation."
  @auth access: [tag: :account_admin], owner: [account: :id]
  def delete(conn, %{"id" => id, "invitation_id" => invitation_id}) do
    case AccountInvitations.withdraw(id, invitation_id, AdminChange.by(conn)) do
      {:ok, _withdrawn} -> send_resp(conn, :no_content, "")
      error -> fail(conn, error)
    end
  end

  @doc "POST /api/accounts/join: joins the signed-in user to the account they were invited to."
  @auth :user
  def join(%{assigns: %{current_user: user}} = conn, %{"token" => token}) do
    case AccountInvitations.join(user, token) do
      {:ok, %{account_id: id}} ->
        account = Accounts.describe_account(user, Repo.get!(Account, id))
        json(conn, ResponseBodies.data(account))

      error ->
        fail(conn, error)
    end
  end

  defp email_invitation(_conn, %Invitation{email: nil}, _account), do: :ok

  defp email_invitation(conn, %Invitation{email: email, note: note, token: token}, account),
    do:
      UserNotifier.deliver_invitation(
        email,
        ${ApiNameCamel}.UIUrl.link(conn, "invite", token),
        conn.assigns.current_user.email,
        note,
        account.name
      )
end
`;

const account_invitations_test = ({
  ApiNameCamel,
  AppNameCamel,
  AppNameSnake,
  ApiNameSnake,
}: ApiAppData) => `defmodule ${ApiNameCamel}.AccountInvitationsTest do
  @moduledoc "Invitations into an account, and what a full account answers"
  use ${ApiNameCamel}.ConnCase, async: false

  import ${ApiNameCamel}.AuthTestHelpers

  alias Ecto.Adapters.SQL.Sandbox

  alias ${ApiNameCamel}.Accounts
  alias ${ApiNameCamel}.Accounts.{AccountInvitations, Invitation}

  alias ${AppNameCamel}.AuthRepo, as: Repo

  setup do
    :ok = Sandbox.checkout(Repo)
    ${ApiNameCamel}.IthibatiHelpers.claim_instance!()
    :ok = Phoenix.PubSub.subscribe(${AppNameCamel}.PubSub, Accounts.members_topic())
    owner = user()
    {:ok, account} = Accounts.create_account(owner, %{"name" => "Crew"})
    {:ok, owner: owner, account: account}
  end

  @doc false
  def full(_account_id, _user_id), do: {:error, :member_limit}

  defp fill_accounts do
    Application.put_env(:${AppNameSnake}_${ApiNameSnake}, :member_limit, {__MODULE__, :full})
    on_exit(fn -> Application.put_env(:${AppNameSnake}_${ApiNameSnake}, :member_limit, nil) end)
  end

  defp invite(owner, account, attrs \\\\ %{}) do
    {:ok, invitation} = AccountInvitations.invite(account, attrs, by(owner))
    invitation
  end

  defp register(email, token),
    do:
      post(build_conn(), "/api/users/register", %{
        user: %{email: email, password: "a long enough password"},
        invitation: token
      })

  defp member_emails(account), do: account |> Accounts.list_members() |> Enum.map(& &1.email)

  test "a new user registers with a password and lands in the account", %{
    owner: owner,
    account: %{id: id} = account
  } do
    %{token: token} = invite(owner, account, %{"email" => "ada@example.com"})
    assert_received {:account_members_changed, [^id]}

    assert "ada@example.com" |> register(token) |> json_response(201)
    assert "ada@example.com" in member_emails(account)
    assert_received {:account_members_changed, [^id]}
    assert AccountInvitations.pending(id) == []
  end

  test "someone else cannot use an addressed invitation, and is not registered", %{
    owner: owner,
    account: account
  } do
    %{token: token} = invite(owner, account, %{"email" => "ada@example.com"})

    assert %{"error" => "identifier_mismatch"} =
             "eve@example.com" |> register(token) |> json_response(422)

    refute Accounts.get_user_by_email("eve@example.com")

    assert %{"error" => "invalid_invitation"} =
             "eve@example.com" |> register("nope") |> json_response(422)
  end

  test "a signed-in user joins once with an open invitation", %{owner: owner, account: account} do
    %{token: token} = invite(owner, account)
    joiner = user()

    assert %{"data" => %{"name" => "Crew", "role" => "member"}} =
             joiner |> api() |> post("/api/accounts/join", %{token: token}) |> json_response(200)

    assert joiner.email in member_emails(account)
    assert {:error, :invalid_invitation} = AccountInvitations.join(user(), token)
  end

  test "joining an account one is in keeps the invitation for someone else", %{
    owner: owner,
    account: account
  } do
    %{token: token} = invite(owner, account)
    member = user()
    {:ok, _member} = Accounts.add_account_member(account, member, by())

    assert {:error, :already_member} = AccountInvitations.join(member, token)
    assert {:ok, _member} = AccountInvitations.join(user(), token)
  end

  test "an invitation without an account joins nothing", %{owner: owner} do
    {:ok, %{token: token}} =
      %Invitation{invited_by_id: owner.id}
      |> Invitation.changeset(%{}, addressed: false)
      |> Repo.insert()

    assert {:error, :not_an_account_invitation} = AccountInvitations.join(user(), token)
    assert "new@example.com" |> register(token) |> json_response(201)
  end

  test "a full account takes nobody, and its invitations stay usable", %{
    owner: owner,
    account: account
  } do
    %{token: token} = invite(owner, account, %{"email" => "ada@example.com"})
    fill_accounts()

    assert {:error, :member_limit} = AccountInvitations.invite(account, %{}, by(owner))
    assert {:error, :member_limit} = Accounts.add_account_member(account, user(), by())

    assert %{"error" => "member_limit"} =
             "ada@example.com" |> register(token) |> json_response(422)

    refute Accounts.get_user_by_email("ada@example.com")

    Application.put_env(:${AppNameSnake}_${ApiNameSnake}, :member_limit, nil)
    assert "ada@example.com" |> register(token) |> json_response(201)
  end

  test "an account's admins invite, list and withdraw; its members and strangers cannot", %{
    owner: owner,
    account: account
  } do
    path = "/api/accounts/#{account.id}/invitations"
    member = user()
    {:ok, _member} = Accounts.add_account_member(account, member, by())

    for refused <- [member, user()] do
      assert refused |> api() |> post(path, %{}) |> response(403)
      assert refused |> api() |> get(path) |> response(403)
    end

    %{"data" => %{"id" => id, "token" => _token}} =
      owner |> api() |> post(path, %{email: "ada@example.com", reason: "New hire"}) |> json_response(201)

    assert %{"data" => [%{"id" => ^id}]} = owner |> api() |> get(path) |> json_response(200)

    other = user()
    {:ok, elsewhere} = Accounts.create_account(other, %{"name" => "Elsewhere"})

    assert other
           |> api()
           |> delete("/api/accounts/#{elsewhere.id}/invitations/#{id}")
           |> response(404)

    assert owner |> api() |> delete("#{path}/#{id}") |> response(204)
    assert AccountInvitations.pending(account.id) == []
  end

  test "someone who has a user is invited by email, and only they join", %{
    owner: owner,
    account: account
  } do
    invited = user()
    %{token: token, email: email} = invite(owner, account, %{"email" => invited.email})
    assert email == invited.email

    assert {:error, :identifier_mismatch} = AccountInvitations.join(user(), token)
    assert {:ok, _member} = AccountInvitations.join(invited, token)

    assert {:error, :already_member} =
             AccountInvitations.invite(account, %{"email" => invited.email}, by(owner))
  end

  test "a disabled account takes nobody in", %{owner: owner, account: account} do
    %{token: token} = invite(owner, account)
    account |> Ecto.Changeset.change(disabled_at: DateTime.utc_now(:second)) |> Repo.update!()
    assert {:error, :invalid_invitation} = AccountInvitations.join(user(), token)
  end

  test "deleting the account deletes its invitations", %{owner: owner, account: account} do
    %{id: id} = invite(owner, account)
    {:ok, _account} = Accounts.delete_account(account, by())
    refute Repo.get(Invitation, id)
  end
end
`;

const add_auth_account_invitations = async (data: ApiAppData) => {
  const { AppDir, AppNameSnake, ApiNameSnake, AuthLibDir } = data,
    app = `${AppNameSnake}_${ApiNameSnake}`,
    accountsDir = join(AuthLibDir, "accounts"),
    controllersDir = join(AuthLibDir, "controllers"),
    testDir = join(AppDir, `${app}/test/${app}`),
    files: [string, string, string][] = [
      [accountsDir, "member_limit.ex", member_limit(data)],
      [accountsDir, "account_invitations.ex", account_invitations(data)],
      [
        controllersDir,
        "account_invitation_json_controller.ex",
        account_invitation_json_controller(data),
      ],
      [testDir, "account_invitations_test.exs", account_invitations_test(data)],
    ];
  return Promise.all(
    files.map(([dir, filename, content]) =>
      generateFile({ dir, filename, content }, "add_auth_account_invitations"),
    ),
  ).then((all) => all.flat());
};

export { add_auth_account_invitations };
