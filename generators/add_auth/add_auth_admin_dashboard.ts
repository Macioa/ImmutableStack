/**
 * Writes the Admin tab of the auth app's dev LiveDashboard (/dev/dashboard/admin): app admins (the admin
 * access tag) sign in there, page through users, accounts and invitations, sign users out, remove passkeys,
 * reset recovery codes, unlink providers, resend or withdraw invitations and set account 2FA policy.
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

/** The Admin context: paged user, account and invitation lists and the actions on them */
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
  alias ${ApiNameCamel}.UIUrl

  alias ${ApiNameCamel}.Accounts.{
    Account,
    ApiToken,
    Invitation,
    OAuthAccounts,
    Recovery,
    SessionRotation,
    TwoFactor,
    User,
    UserNotifier
  }
  alias Ithibati.Identity.{Invitations, Passkeys, RecoveryCodes}

  @limit 10

  @doc "True when the user holds the app-wide admin tag."
  def admin?(%User{} = user), do: Accounts.user_has_access?(user, ["admin"], [])
  def admin?(_user), do: false

  @doc "The page size of every admin list."
  def page_size, do: @limit

  @doc "One page of users whose email contains the text, newest first, and how many match: {rows, total}."
  def search_users(text, page \\\\ 0),
    do: from(u in User, where: like(u.email, ^"%#{text}%"), order_by: [desc: u.inserted_at]) |> paged(page)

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

  @doc "One page of invitations not yet accepted, newest first, and how many there are: {rows, total}."
  def pending_invitations(page \\\\ 0),
    do: Invitations.pending_query() |> exclude(:order_by) |> order_by(desc: :inserted_at) |> paged(page)

  @doc "Withdraws a pending invitation."
  def withdraw_invitation(id) do
    case Repo.get(Invitation, id) do
      nil -> {:error, :not_found}
      invitation -> Invitations.withdraw(invitation)
    end
  end

  @doc "Withdraws a pending invitation and emails a fresh link to the same address, from the admin."
  def resend_invitation(id, %User{} = admin) do
    with %Invitation{email: email, note: note} = old when is_binary(email) <- Repo.get(Invitation, id),
         {:ok, _withdrawn} <- Invitations.withdraw(old),
         {:ok, fresh} <-
           %Invitation{invited_by_id: admin.id}
           |> Invitation.changeset(%{"email" => email, "note" => note}, addressed: true)
           |> Repo.insert() do
      UserNotifier.deliver_invitation(email, UIUrl.link(%Plug.Conn{}, "invite", fresh.token), admin.email, note)
    else
      nil -> {:error, :not_found}
      %Invitation{} -> {:error, :no_email}
      error -> error
    end
  end

  @doc "Invalidates a user's recovery codes by issuing a new set nobody sees; the user makes their own set in settings."
  def reset_recovery_codes(user_id), do: with_user(user_id, &RecoveryCodes.regenerate(&1, count: Recovery.count()))

  @doc "How long an access token outlives a signed-out session, in seconds."
  def access_token_ttl, do: ApiToken.ttl()

  @doc "One page of accounts whose name contains the text, by name, and how many match: {rows, total}."
  def search_accounts(text, page \\\\ 0),
    do: from(a in Account, where: like(a.name, ^"%#{text}%"), order_by: a.name) |> paged(page)

  defp paged(query, page) do
    rows = query |> limit(^@limit) |> offset(^(page * @limit)) |> Repo.all()
    total = query |> exclude(:order_by) |> select([q], count(q.id)) |> Repo.one()
    {rows, total}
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

/** The plug and on_mount hook that tell the Admin tab whether its viewer holds the admin tag */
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

  def call(conn, _opts), do: Plug.Conn.delete_session(conn, @key)

  def on_mount(:default, _params, session, socket) do
    user = session |> Map.get(@key) |> user()
    {:cont, Phoenix.Component.assign(socket, admin?: Admin.admin?(user), admin_user: user)}
  end

  defp user(nil), do: nil
  defp user(id), do: Repo.get(User, id)
end
`;

/** The LiveDashboard page that renders the Admin tab, or a sign-in form for anyone else */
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
    socket =
      assign(socket,
        user_query: "",
        selected: nil,
        account_query: "",
        notice: nil,
        users: [],
        users_total: 0,
        users_page: 0,
        accounts: [],
        accounts_total: 0,
        accounts_page: 0,
        invitations: [],
        invitations_total: 0,
        invitations_page: 0
      )

    {:ok, if(socket.assigns[:admin?], do: load(socket, :invitations), else: socket)}
  end

  defp load(socket, list) do
    {rows, total} = fetch(socket.assigns, list)
    assign(socket, [{list, rows}, {:"#{list}_total", total}])
  end

  defp fetch(%{user_query: q, users_page: page}, :users), do: Admin.search_users(q, page)
  defp fetch(%{account_query: q, accounts_page: page}, :accounts), do: Admin.search_accounts(q, page)
  defp fetch(%{invitations_page: page}, :invitations), do: Admin.pending_invitations(page)

  defp list("users"), do: :users
  defp list("accounts"), do: :accounts
  defp list("invitations"), do: :invitations

  @impl true
  def handle_event(_event, _params, %{assigns: %{admin?: false}} = socket), do: {:noreply, socket}

  def handle_event("search_users", %{"q" => q}, socket),
    do: {:noreply, socket |> assign(user_query: q, users_page: 0) |> load(:users)}

  def handle_event("page", %{"list" => name, "to" => to}, socket) do
    list = list(name)
    {:noreply, socket |> assign(:"#{list}_page", String.to_integer(to)) |> load(list)}
  end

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
    {:noreply, socket |> assign(notice: "Invitation withdrawn") |> load(:invitations)}
  end

  def handle_event("resend_invitation", %{"id" => id}, socket) do
    notice =
      case Admin.resend_invitation(id, socket.assigns.admin_user) do
        {:error, reason} -> "Failed: #{inspect(reason)}"
        _sent -> "Invitation resent"
      end

    {:noreply, socket |> assign(notice: notice) |> load(:invitations)}
  end

  def handle_event("reset_recovery_codes", %{"id" => id}, socket),
    do: id |> Admin.reset_recovery_codes() |> done(socket, id, "Recovery codes reset")

  def handle_event("search_accounts", %{"q" => q}, socket),
    do: {:noreply, socket |> assign(account_query: q, accounts_page: 0) |> load(:accounts)}

  def handle_event("toggle_policy", %{"id" => id, "field" => field, "on" => on}, socket) do
    _result = Admin.set_account_policy(id, policy(field), on == "true")

    {:noreply,
     socket |> assign(notice: "Policy saved") |> load(:accounts)}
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
  def render(%{admin?: false} = assigns) do
    ~H"""
    <div class="card mb-4" id="admin-sign-in" phx-update="ignore">
      <div class="card-body">
        <h5 class="card-title">Sign in as an admin</h5>
        <form onsubmit="event.preventDefault(); const f = new FormData(this), m = this.querySelector('.msg'); fetch('/api/users/log_in', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({email: f.get('email'), password: f.get('password')})}).then(r => r.json().then(b => r.ok && !b.challenge ? location.reload() : m.textContent = b.error || 'Sign-in needs another step or failed'))">
          <input name="email" type="email" placeholder="Email" class="form-control mb-2" required />
          <input name="password" type="password" placeholder="Password" class="form-control mb-2" required />
          <button class="btn btn-primary btn-sm">Sign in</button>
          <p class="msg text-danger mt-2"></p>
        </form>
        <p class="text-muted">Signed in already? This tab needs the admin tag.</p>
      </div>
    </div>
    """
  end

  def render(assigns) do
    ~H"""
    <div class="admin-page">
      <div class="d-flex justify-content-between align-items-center mb-3">
        <span>Signed in as {@admin_user.email}</span>
        <button id="admin-sign-out" class="btn btn-outline-secondary btn-sm" onclick="fetch('/api/users/log_out', {method: 'DELETE'}).then(() => location.reload())">
          Sign out
        </button>
      </div>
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
          <.pager list="users" page={@users_page} total={@users_total} />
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
          <p class="text-muted">
            Access tokens are not stored: each lasts up to {Admin.access_token_ttl()}s and none is issued after its session is signed out.
          </p>
          <div style="max-height: 490px; overflow-y: auto">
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
          </div>

          <h6>Passkeys ({length(@selected.passkeys)}) · recovery codes left: {@selected.recovery_codes}</h6>
          <button class="btn btn-outline-danger btn-sm" phx-click="reset_recovery_codes" phx-value-id={@selected.user.id} data-confirm="Invalidate this user's recovery codes? They will need to make a new set in settings.">
            Reset recovery codes
          </button>
          <div style="max-height: 490px; overflow-y: auto">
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
          </div>

          <h6>Linked providers ({length(@selected.providers)})</h6>
          <div style="max-height: 490px; overflow-y: auto">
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
      </div>

      <div class="card mb-4">
        <div class="card-body">
          <h5 class="card-title">Pending invitations ({@invitations_total})</h5>
          <table class="table">
            <tr :for={i <- @invitations}>
              <td>{i.email}</td>
              <td>{i.inserted_at}</td>
              <td>
                <button :if={i.email} class="btn btn-link btn-sm" phx-click="resend_invitation" phx-value-id={i.id}>Resend</button>
                <button class="btn btn-link btn-sm" phx-click="withdraw_invitation" phx-value-id={i.id}>Withdraw</button>
              </td>
            </tr>
          </table>
          <.pager list="invitations" page={@invitations_page} total={@invitations_total} />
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
          <.pager list="accounts" page={@accounts_page} total={@accounts_total} />
        </div>
      </div>
    </div>
    """
  end

  defp pager(assigns) do
    assigns =
      assign(assigns,
        first: assigns.page * Admin.page_size() + 1,
        last: min((assigns.page + 1) * Admin.page_size(), assigns.total)
      )

    ~H"""
    <div :if={@total > 0} class="d-flex align-items-center gap-2">
      <button class="btn btn-outline-secondary btn-sm" disabled={@page == 0} phx-click="page" phx-value-list={@list} phx-value-to={@page - 1}>Prev</button>
      <span>{@first}–{@last} of {@total}</span>
      <button class="btn btn-outline-secondary btn-sm" disabled={@last >= @total} phx-click="page" phx-value-list={@list} phx-value-to={@page + 1}>Next</button>
    </div>
    """
  end
end
`;

/** Tests for the Admin tab: who sees it, paging and each action */
const admin_dashboard_test = ({
  AppNameCamel,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.AdminDashboardTest do
  use ${ApiNameCamel}.ConnCase, async: false

  import ${ApiNameCamel}.AuthTestHelpers
  import Phoenix.LiveViewTest

  alias ${ApiNameCamel}.{Accounts, Admin}
  alias ${ApiNameCamel}.Accounts.{Invitation, SessionRotation}

  @path "/dev/dashboard/admin"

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

  defp invitation(email) do
    %Invitation{}
    |> Invitation.changeset(%{"email" => email}, addressed: true)
    |> ${AppNameCamel}.AuthRepo.insert!()
  end

  test "a visitor gets the sign-in form, not the tools", %{conn: conn} do
    html = conn |> get(@path) |> html_response(200)
    assert html =~ "Sign in as an admin"
    refute html =~ "Pending invitations"
  end

  test "a signed-in user without the admin tag gets the sign-in form", %{conn: conn} do
    {:ok, _view, html} = conn |> browser(user()) |> live(@path)
    assert html =~ "Sign in as an admin"
    refute html =~ "Pending invitations"
  end

  test "account_admin in an account is not an app admin", %{conn: conn} do
    owner = user()
    account(owner, "Acme")
    {:ok, _view, html} = conn |> browser(owner) |> live(@path)
    refute html =~ "Pending invitations"
  end

  test "a non-admin's events change nothing", %{conn: conn} do
    target = user()
    _token = Accounts.generate_user_session_token(target)
    {:ok, view, _html} = conn |> browser(user()) |> live(@path)
    render_hook(view, "revoke_sessions", %{"id" => target.id})
    assert [_session] = Admin.user_details(target.id).sessions
  end

  test "an admin signed in through the UI's access cookie reaches the live tab" do
    conn = admin_user().email |> log_in() |> recycle() |> get(@path)
    assert html_response(conn, 200) =~ "Pending invitations"
    assert {:ok, _view, html} = conn |> recycle() |> live(@path)
    assert html =~ "Signed in as"
  end

  test "the rest of the dashboard keeps its own links", %{conn: conn} do
    html = conn |> browser(admin_user()) |> get("/dev/dashboard/home") |> html_response(200)
    assert html =~ ~s(href="/dev/dashboard/processes")
    refute html =~ "/admin/dashboard"
    assert conn |> get("/dev/dashboard") |> redirected_to() =~ "/dev/dashboard"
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

  test "lists page by page_size" do
    Enum.each(1..12, fn n -> user("paged#{n}x") end)
    {first, 12} = Admin.search_users("paged", 0)
    {second, 12} = Admin.search_users("paged", 1)
    assert length(first) == Admin.page_size()
    assert length(second) == 12 - Admin.page_size()
  end

  test "the live pager moves through users", %{conn: conn} do
    Enum.each(1..12, fn n -> user("pager#{n}x") end)
    {:ok, view, _html} = conn |> browser(admin_user()) |> live(@path)
    view |> element("#admin-user-search") |> render_change(%{q: "pager"})
    assert render(view) =~ "1–10 of 12"
    view |> element("button[phx-value-list=users]", "Next") |> render_click()
    assert render(view) =~ "11–12 of 12"
  end

  test "resending an invitation replaces it and emails the new link" do
    admin = admin_user()
    old = invitation("guest@example.com")
    assert {:ok, _email} = Admin.resend_invitation(old.id, admin)
    {[fresh], 1} = Admin.pending_invitations()
    assert fresh.email == "guest@example.com"
    refute fresh.id == old.id
  end

  test "resetting recovery codes issues a fresh full set" do
    target = user()
    assert [_ | _] = Admin.reset_recovery_codes(target.id)
    assert Admin.user_details(target.id).recovery_codes == ${ApiNameCamel}.Accounts.Recovery.count()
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
    assert {:error, :not_found} = Admin.resend_invitation(id, admin_user())
    assert {:error, :not_found} = Admin.reset_recovery_codes(id)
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
