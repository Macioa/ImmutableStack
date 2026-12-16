/**
 * Writes the Admin tab of the auth app's LiveDashboard: app admins (the admin access tag) find users and
 * sign them out, remove passkeys, unlink providers, withdraw invitations and set account 2FA policy.
 *
 * @module generators/add_auth/add_auth_admin_dashboard
 * @example
 * ```ts
 * import { add_auth_admin_dashboard } from "@/generators/add_auth/add_auth_admin_dashboard";
 * await add_auth_admin_dashboard(apiAppData);
 * ```
 */
import { join } from "@/utils/path";
import { generateFiles } from "..";
import { ApiAppData } from "../add_api";

/** The Admin context: user, session, passkey, provider, invitation and account policy actions */
const admin_context = ({
  AppNameCamel,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.Admin do
  @moduledoc """
  App admin tools behind the LiveDashboard Admin tab: find users and accounts, sign a user out,
  remove a passkey, unlink a provider, withdraw an invitation and set an account's 2FA policy.

  Only users holding the app-wide \`admin\` access tag reach it (see \`${ApiNameCamel}.Admin.OnMount\`).

  ## Examples

      ${ApiNameCamel}.Admin.search_users("ada")
      ${ApiNameCamel}.Admin.user_details(user_id)
      ${ApiNameCamel}.Admin.revoke_sessions(user_id)
  """
  import Ecto.Query

  alias ${AppNameCamel}.AuthRepo, as: Repo
  alias ${ApiNameCamel}.Accounts
  alias ${ApiNameCamel}.Accounts.{Account, Invitation, OAuthAccounts, SessionRotation, TwoFactor, User}
  alias Ithibati.Identity.{Invitations, Passkeys, RecoveryCodes}

  @limit 25

  @doc "True when the user holds the app-wide admin tag."
  def admin?(%User{} = user), do: Accounts.user_has_access?(user, ["admin"], [])
  def admin?(_user), do: false

  @doc "Users whose email contains the text, newest first."
  def search_users(text) do
    from(u in User, where: like(u.email, ^"%#{text}%"), order_by: [desc: u.inserted_at], limit: @limit)
    |> Repo.all()
  end

  @doc "A user with their sessions, passkeys, recovery codes, providers and 2FA status, or nil."
  def user_details(id) do
    case Repo.get(User, id) do
      nil -> nil
      user -> details(user)
    end
  end

  defp details(user),
    do: %{
      user: user,
      two_factor: TwoFactor.status(user),
      sessions: sessions(user),
      passkeys: Passkeys.list_keys(user),
      recovery_codes: RecoveryCodes.remaining(user),
      providers: OAuthAccounts.list(user)
    }

  defp sessions(%User{id: id}) do
    from(r in SessionRotation,
      join: s in Ithibati.Session,
      on: s.token_hash == r.token_hash,
      where: r.user_id == ^id and is_nil(r.consumed_at),
      order_by: [desc: r.inserted_at]
    )
    |> Repo.all()
  end

  @doc "Signs the user out of every session."
  def revoke_sessions(user_id), do: with_user(user_id, &Accounts.revoke_all_user_sessions/1)

  @doc "Signs out one session family and disconnects its sockets."
  def revoke_session(family_id) do
    family_id
    |> SessionRotation.revoke_family()
    |> then(&Ithibati.Web.Gate.disconnect_sessions(${ApiNameCamel}.Endpoint, &1))
  end

  @doc "Removes a user's passkey, even the last one: they keep recovery codes and their password."
  def remove_passkey(user_id, key_id), do: with_user(user_id, &Passkeys.delete_key(&1, key_id, last: :allow))

  @doc "Unlinks one of a user's sign-in providers."
  def unlink_provider(user_id, token_id), do: with_user(user_id, &OAuthAccounts.unlink(&1, token_id))

  @doc "Invitations not yet accepted."
  def pending_invitations, do: Invitations.pending()

  @doc "Withdraws a pending invitation."
  def withdraw_invitation(id) do
    case Repo.get(Invitation, id) do
      nil -> {:error, :not_found}
      invitation -> Invitations.withdraw(invitation)
    end
  end

  @doc "Accounts whose name contains the text."
  def search_accounts(text) do
    from(a in Account, where: like(a.name, ^"%#{text}%"), order_by: a.name, limit: @limit)
    |> Repo.all()
  end

  @doc "Sets require_2fa or allow_email_codes on an account."
  def set_account_policy(account_id, field, enabled) when field in [:require_2fa, :allow_email_codes] do
    case Repo.get(Account, account_id) do
      nil -> {:error, :not_found}
      account -> account |> Account.changeset(%{field => enabled}) |> Repo.update()
    end
  end

  defp with_user(user_id, fun) do
    case Repo.get(User, user_id) do
      nil -> {:error, :not_found}
      user -> fun.(user)
    end
  end
end
`;

/** The plug and on_mount guard that keep the admin dashboard to holders of the admin tag */
const admin_on_mount = ({
  AppNameCamel,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.Admin.OnMount do
  @moduledoc """
  Guards the admin LiveDashboard on every mount, including the websocket reconnect the router
  plugs never see: only a user who still holds the app-wide admin tag stays.

  The UI signs in with the access cookie, which the websocket cannot read, so the router's
  \`:admin\` pipeline (as a plug) puts the checked user's id in the signed session for the mount.

  ## Examples

      plug(${ApiNameCamel}.Admin.OnMount)
      live_dashboard("/dashboard", on_mount: [${ApiNameCamel}.Admin.OnMount])
  """
  @behaviour Plug

  alias ${AppNameCamel}.AuthRepo, as: Repo
  alias ${ApiNameCamel}.Accounts.User
  alias ${ApiNameCamel}.Admin

  @key "admin_user_id"

  @impl Plug
  def init(opts), do: opts

  @impl Plug
  def call(%{assigns: %{current_user: %User{id: id}}} = conn, _opts),
    do: Plug.Conn.put_session(conn, @key, id)

  def on_mount(:default, _params, session, socket) do
    user = session |> Map.get(@key) |> user()

    case Admin.admin?(user) do
      true -> {:cont, Phoenix.Component.assign(socket, :current_user, user)}
      false -> {:halt, Phoenix.LiveView.redirect(socket, to: "/users/log_in")}
    end
  end

  defp user(nil), do: nil
  defp user(id), do: Repo.get(User, id)
end
`;

/** The LiveDashboard page that renders the Admin tab */
const admin_dashboard_page = ({
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.Admin.DashboardPage do
  @moduledoc """
  The Admin tab of the LiveDashboard: find a user and manage their sessions, passkeys and linked
  providers, withdraw invitations and set each account's 2FA policy. The actions live in
  \`${ApiNameCamel}.Admin\`; this page only renders them.

  ## Examples

      live_dashboard("/dashboard", additional_pages: [admin: ${ApiNameCamel}.Admin.DashboardPage])
  """
  use Phoenix.LiveDashboard.PageBuilder

  alias ${ApiNameCamel}.Admin

  @impl true
  def menu_link(_session, _capabilities), do: {:ok, "Admin"}

  @impl true
  def mount(_params, _session, socket) do
    {:ok,
     assign(socket,
       user_query: "",
       users: [],
       selected: nil,
       account_query: "",
       accounts: [],
       invitations: Admin.pending_invitations(),
       notice: nil
     )}
  end

  @impl true
  def handle_event("search_users", %{"q" => q}, socket),
    do: {:noreply, assign(socket, user_query: q, users: Admin.search_users(q))}

  def handle_event("select_user", %{"id" => id}, socket),
    do: {:noreply, assign(socket, selected: Admin.user_details(id), notice: nil)}

  def handle_event("revoke_sessions", %{"id" => id}, socket),
    do: id |> Admin.revoke_sessions() |> done(socket, id, "Signed out of every session")

  def handle_event("revoke_session", %{"family" => family, "id" => id}, socket),
    do: family |> Admin.revoke_session() |> done(socket, id, "Session signed out")

  def handle_event("remove_passkey", %{"key" => key, "id" => id}, socket),
    do: id |> Admin.remove_passkey(key) |> done(socket, id, "Passkey removed")

  def handle_event("unlink_provider", %{"token" => token, "id" => id}, socket),
    do: id |> Admin.unlink_provider(token) |> done(socket, id, "Provider unlinked")

  def handle_event("withdraw_invitation", %{"id" => id}, socket) do
    _result = Admin.withdraw_invitation(id)
    {:noreply, assign(socket, invitations: Admin.pending_invitations(), notice: "Invitation withdrawn")}
  end

  def handle_event("search_accounts", %{"q" => q}, socket),
    do: {:noreply, assign(socket, account_query: q, accounts: Admin.search_accounts(q))}

  def handle_event("toggle_policy", %{"id" => id, "field" => field, "on" => on}, socket) do
    _result = Admin.set_account_policy(id, policy(field), on == "true")

    {:noreply,
     assign(socket, accounts: Admin.search_accounts(socket.assigns.account_query), notice: "Policy saved")}
  end

  defp policy("require_2fa"), do: :require_2fa
  defp policy("allow_email_codes"), do: :allow_email_codes

  defp done(result, socket, id, message) do
    notice =
      case result do
        {:error, reason} -> "Failed: #{inspect(reason)}"
        _ok -> message
      end

    {:noreply, assign(socket, selected: Admin.user_details(id), notice: notice)}
  end

  @impl true
  def render(assigns) do
    ~H"""
    <div class="admin-page">
      <p :if={@notice} class="alert alert-info">{@notice}</p>

      <div class="card mb-4">
        <div class="card-body">
          <h5 class="card-title">Users</h5>
          <form id="admin-user-search" phx-submit="search_users" phx-change="search_users">
            <input name="q" value={@user_query} placeholder="Search by email" class="form-control" phx-debounce="300" />
          </form>
          <table class="table table-hover mt-2">
            <tr :for={u <- @users} phx-click="select_user" phx-value-id={u.id} style="cursor: pointer">
              <td>{u.email}</td>
              <td>{if u.confirmed_at, do: "confirmed", else: "unconfirmed"}</td>
            </tr>
          </table>
        </div>
      </div>

      <div :if={@selected} class="card mb-4" id="admin-user">
        <div class="card-body">
          <h5 class="card-title">{@selected.user.email}</h5>
          <p>2FA: {if @selected.two_factor.two_factor_enabled, do: "on", else: "off"} · methods: {Enum.join(@selected.two_factor.methods, ", ")}</p>

          <h6>Sessions ({length(@selected.sessions)})</h6>
          <button class="btn btn-danger btn-sm" phx-click="revoke_sessions" phx-value-id={@selected.user.id}>
            Sign out everywhere
          </button>
          <table class="table">
            <tr :for={s <- @selected.sessions}>
              <td>{s.inserted_at}</td>
              <td>{s.account_scope}</td>
              <td>
                <button class="btn btn-link btn-sm" phx-click="revoke_session" phx-value-family={s.family_id} phx-value-id={@selected.user.id}>
                  Sign out
                </button>
              </td>
            </tr>
          </table>

          <h6>Passkeys ({length(@selected.passkeys)}) · recovery codes left: {@selected.recovery_codes}</h6>
          <table class="table">
            <tr :for={k <- @selected.passkeys}>
              <td>{k.name}</td>
              <td>
                <button class="btn btn-link btn-sm" phx-click="remove_passkey" phx-value-key={k.id} phx-value-id={@selected.user.id}>
                  Remove
                </button>
              </td>
            </tr>
          </table>

          <h6>Linked providers ({length(@selected.providers)})</h6>
          <table class="table">
            <tr :for={p <- @selected.providers}>
              <td>{p.provider}</td>
              <td>{p.provider_email}</td>
              <td>
                <button class="btn btn-link btn-sm" phx-click="unlink_provider" phx-value-token={p.id} phx-value-id={@selected.user.id}>
                  Unlink
                </button>
              </td>
            </tr>
          </table>
        </div>
      </div>

      <div class="card mb-4">
        <div class="card-body">
          <h5 class="card-title">Pending invitations ({length(@invitations)})</h5>
          <table class="table">
            <tr :for={i <- @invitations}>
              <td>{i.email}</td>
              <td>{i.inserted_at}</td>
              <td>
                <button class="btn btn-link btn-sm" phx-click="withdraw_invitation" phx-value-id={i.id}>Withdraw</button>
              </td>
            </tr>
          </table>
        </div>
      </div>

      <div class="card mb-4">
        <div class="card-body">
          <h5 class="card-title">Account 2FA policy</h5>
          <form id="admin-account-search" phx-submit="search_accounts" phx-change="search_accounts">
            <input name="q" value={@account_query} placeholder="Search by account name" class="form-control" phx-debounce="300" />
          </form>
          <table class="table mt-2">
            <tr :for={a <- @accounts}>
              <td>{a.name}</td>
              <td>
                <button class="btn btn-outline-primary btn-sm" phx-click="toggle_policy" phx-value-id={a.id} phx-value-field="require_2fa" phx-value-on={to_string(!a.require_2fa)}>
                  Require 2FA: {if a.require_2fa, do: "on", else: "off"}
                </button>
              </td>
              <td>
                <button class="btn btn-outline-primary btn-sm" phx-click="toggle_policy" phx-value-id={a.id} phx-value-field="allow_email_codes" phx-value-on={to_string(!a.allow_email_codes)}>
                  Email codes: {if a.allow_email_codes, do: "allowed", else: "blocked"}
                </button>
              </td>
            </tr>
          </table>
        </div>
      </div>
    </div>
    """
  end
end
`;

/** Tests for access to the Admin tab and each of its actions */
const admin_dashboard_test = ({
  AppNameCamel,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.AdminDashboardTest do
  use ${ApiNameCamel}.ConnCase, async: false

  import ${ApiNameCamel}.AuthTestHelpers
  import Phoenix.LiveViewTest

  alias ${ApiNameCamel}.{Accounts, Admin}
  alias ${ApiNameCamel}.Accounts.SessionRotation

  @path "/admin/dashboard/admin"

  setup do
    :ok = Ecto.Adapters.SQL.Sandbox.checkout(${AppNameCamel}.AuthRepo)
    Ecto.Adapters.SQL.Sandbox.mode(${AppNameCamel}.AuthRepo, {:shared, self()})
    ${ApiNameCamel}.IthibatiHelpers.claim_instance!()
    :ok
  end

  defp browser(conn, user),
    do: init_test_session(conn, user_token: Accounts.generate_user_session_token(user))

  defp admin_user do
    admin = user("admin")
    {:ok, _grant} = Accounts.grant_access(admin, "admin")
    admin
  end

  test "a visitor is refused", %{conn: conn} do
    assert conn |> get(@path) |> response(401)
  end

  test "an admin signed in through the UI's access cookie reaches the live tab" do
    admin = admin_user()
    conn = admin.email |> log_in() |> recycle() |> get(@path)
    assert html_response(conn, 200) =~ "Pending invitations"
    assert {:ok, _view, html} = conn |> recycle() |> live(@path)
    assert html =~ "Pending invitations"
  end

  test "a signed-in user without the admin tag is refused", %{conn: conn} do
    assert conn |> browser(user()) |> get(@path) |> response(403)
  end

  test "account_admin in an account is not an app admin", %{conn: conn} do
    owner = user()
    account(owner, "Acme")
    assert conn |> browser(owner) |> get(@path) |> response(403)
  end

  test "an admin sees the Admin tab", %{conn: conn} do
    assert conn |> browser(admin_user()) |> get(@path) |> html_response(200) =~ "Pending invitations"
  end

  test "an admin finds a user and signs them out everywhere", %{conn: conn} do
    target = user("target")
    _token = Accounts.generate_user_session_token(target)
    {:ok, view, _html} = conn |> browser(admin_user()) |> live(@path)

    view |> element("#admin-user-search") |> render_change(%{q: target.email})
    view |> element("tr[phx-value-id='#{target.id}']") |> render_click()
    assert view |> element("#admin-user") |> render() =~ "Sessions (1)"

    view |> element("#admin-user button", "Sign out everywhere") |> render_click()
    assert view |> element("#admin-user") |> render() =~ "Sessions (0)"
  end

  test "the live mount re-checks the admin tag" do
    user = user()
    session = %{"admin_user_id" => user.id}
    assert {:halt, _socket} = Admin.OnMount.on_mount(:default, %{}, session, %Phoenix.LiveView.Socket{})
  end

  test "revoke_session signs out one family" do
    target = user()
    _token = Accounts.generate_user_session_token(target)
    [%{family_id: family}] = Admin.user_details(target.id).sessions
    Admin.revoke_session(family)
    assert [] == Admin.user_details(target.id).sessions
    refute ${AppNameCamel}.AuthRepo.get_by(SessionRotation, family_id: family)
  end

  test "an admin sets an account's 2FA policy" do
    account = account(user(), "Policy")
    assert {:ok, %{require_2fa: true}} = Admin.set_account_policy(account.id, :require_2fa, true)
    assert {:ok, %{allow_email_codes: false}} = Admin.set_account_policy(account.id, :allow_email_codes, false)
  end

  test "an admin unlinks a user's provider" do
    target = user()
    profile = %{"id" => 7, "email" => target.email}
    {:ok, token} = ${ApiNameCamel}.Accounts.OAuthAccounts.link(target, "github", profile, %{"access_token" => "t"})
    assert {:ok, _token} = Admin.unlink_provider(target.id, token.id)
    assert [] == Admin.user_details(target.id).providers
  end

  test "missing rows answer not_found" do
    id = Ecto.UUID.generate()
    assert {:error, :not_found} = Admin.revoke_sessions(id)
    assert {:error, :not_found} = Admin.withdraw_invitation(id)
    assert {:error, :not_found} = Admin.set_account_policy(id, :require_2fa, true)
  end
end
`;

/** Writes every file of the Admin tab */
const add_auth_admin_dashboard = (appData: ApiAppData) => {
  const { AuthLibDir, AuthTestDir } = appData;

  return generateFiles(
    [
      [AuthLibDir, "admin.ex", admin_context(appData)],
      [join(AuthLibDir, "admin"), "on_mount.ex", admin_on_mount(appData)],
      [join(AuthLibDir, "admin"), "dashboard_page.ex", admin_dashboard_page(appData)],
      [AuthTestDir, "admin_dashboard_test.exs", admin_dashboard_test(appData)],
    ],
    "add_auth_admin_dashboard",
  );
};

export { add_auth_admin_dashboard };
