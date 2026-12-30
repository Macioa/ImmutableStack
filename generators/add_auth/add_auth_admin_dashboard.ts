/**
 * Writes the Admin page of the auth app's LiveDashboard, /dev/dashboard/admin in dev and /admin everywhere:
 * the context behind it, the guard on every mount, and the page that holds its tabs' state and events.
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

  alias ${ApiNameCamel}.Accounts
  alias ${ApiNameCamel}.Admin.Roles
  alias ${ApiNameCamel}.UIUrl

  alias ${AppNameCamel}.AuthRepo, as: Repo

  alias ${ApiNameCamel}.Accounts.{
    AccessTag,
    Account,
    AccountInvitations,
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
  alias Ithibati.Web.Gate

  @limit 10

  @doc "True when the user holds the app-wide admin tag and is not locked."
  def admin?(%User{locked_at: nil} = user), do: Accounts.user_has_access?(user, ["admin"], [])
  def admin?(_user), do: false

  @doc """
  Runs an action that could take admin rights away, unless the admin would do it to themselves. It
  runs alone and only while the admin still is one, so at least one admin always remains.
  """
  def guarded(%User{id: id}, id, _action), do: {:error, :yourself}

  def guarded(%User{id: admin_id}, user_id, action) do
    Repo.transaction(fn ->
      Repo.update_all(from(t in AccessTag, where: t.name == "admin"), set: [name: "admin"])

      with true <- admin_id |> Accounts.find_user() |> admin?() || {:error, :not_an_admin},
           {:ok, result} <- with_user(user_id, action) do
        result
      else
        {:error, reason} -> Repo.rollback(reason)
      end
    end)
  end

  @doc "The page size of every admin list."
  def page_size, do: @limit

  @doc "One page of users whose email contains the text, newest first, and how many match: {rows, total}."
  def search_users(text, page \\\\ 0),
    do: User |> containing(:email, text) |> order_by(desc: :inserted_at) |> paged(page)

  @doc "A user with their sessions, passkeys, recovery codes, providers and 2FA status, or nil."
  def user_details(id) do
    case Accounts.find_user(id) do
      nil -> nil
      user -> details(user)
    end
  end

  defp details(user),
    do: %{
      user: user,
      accounts: Roles.accounts(user),
      app_tags: Roles.app_tags(user),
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
    |> then(&Gate.disconnect_sessions(${ApiNameCamel}.Endpoint, &1))
  end

  @doc "Removes a user's passkey, even the last one: they keep recovery codes and their password."
  def remove_passkey(user_id, key_id),
    do: with_user(user_id, &Passkeys.delete_key(&1, key_id, last: :allow))

  @doc "Unlinks one of a user's sign-in providers."
  def unlink_provider(user_id, token_id),
    do: with_user(user_id, &OAuthAccounts.unlink(&1, token_id))

  @doc "One page of invitations not yet accepted, newest first, and how many there are: {rows, total}."
  def pending_invitations(page \\\\ 0),
    do:
      Invitations.pending_query()
      |> exclude(:order_by)
      |> order_by(desc: :inserted_at)
      |> paged(page)

  @doc "Withdraws a pending invitation."
  def withdraw_invitation(id), do: with_row(Invitation, id, &Invitations.withdraw/1)

  @doc """
  Withdraws a pending invitation and emails a fresh link to the same address, from the admin. One
  into an account stays one. When no fresh one can be made, the old one stays.
  """
  def resend_invitation(id, %User{} = admin), do: with_row(Invitation, id, &resend(&1, admin))

  defp resend(%Invitation{email: nil}, _admin), do: {:error, :no_email}

  defp resend(%Invitation{email: email, note: note} = old, admin) do
    %{account: account} = Repo.preload(old, :account)

    with {:ok, fresh} <- Repo.transaction(fn -> replace_invitation(old, account, admin) end) do
      UserNotifier.deliver_invitation(
        email,
        UIUrl.link(%Plug.Conn{}, "invite", fresh.token),
        admin.email,
        note,
        account && account.name
      )
    end
  end

  defp replace_invitation(%{email: email, note: note} = old, account, admin) do
    attrs = %{"email" => email, "note" => note}

    with {:ok, _withdrawn} <- Invitations.withdraw(old),
         {:ok, fresh} <- invite_again(account, admin, attrs) do
      fresh
    else
      {:error, reason} -> Repo.rollback(reason)
    end
  end

  defp invite_again(nil, admin, attrs) do
    %Invitation{invited_by_id: admin.id}
    |> Invitation.changeset(attrs, addressed: true)
    |> Repo.insert()
  end

  defp invite_again(account, admin, attrs), do: AccountInvitations.invite(account, admin, attrs)

  @doc "Invalidates a user's recovery codes by issuing a new set nobody sees; the user makes their own set in settings."
  def reset_recovery_codes(user_id),
    do: with_user(user_id, &RecoveryCodes.regenerate(&1, count: Recovery.count()))

  @doc "How long an access token outlives a signed-out session, in seconds."
  def access_token_ttl, do: ApiToken.ttl()

  @doc "One page of accounts whose name contains the text, by name, and how many match: {rows, total}."
  def search_accounts(text, page \\\\ 0),
    do: Account |> containing(:name, text) |> order_by(:name) |> paged(page)

  @doc "The schema's rows whose field contains the text."
  def containing(schema, field, text),
    do: from(r in schema, where: like(field(r, ^field), ^"%#{text}%"))

  @doc "One page of a query's rows and how many rows it has: {rows, total}."
  def paged(query, page) do
    rows = query |> limit(^@limit) |> offset(^(page * @limit)) |> Repo.all()
    total = query |> exclude(:order_by) |> select([q], count(q.id)) |> Repo.one()
    {rows, total}
  end

  @doc "Sets require_2fa or allow_email_codes on an account."
  def set_account_policy(account_id, field, enabled)
      when field in [:require_2fa, :allow_email_codes],
      do:
        with_row(
          Account,
          account_id,
          &(&1 |> Account.changeset(%{field => enabled}) |> Repo.update())
        )

  @doc "Clears the user's two-factor methods and requirement, then signs them out everywhere."
  def reset_two_factor(user_id) do
    with {:ok, user} <- with_user(user_id, &TwoFactor.reset/1) do
      Accounts.revoke_all_user_sessions(user)
      {:ok, user}
    end
  end

  @doc "Runs the function with the user, or answers not_found."
  def with_user(user_id, fun), do: with_row(User, user_id, fun)

  @doc "Runs the function with the schema's row, or answers not_found."
  def with_row(schema, id, fun) do
    case Repo.get(schema, id) do
      nil -> {:error, :not_found}
      row -> fun.(row)
    end
  end
end
`;

/** The plug and on_mount hooks that tell the Admin page whether its viewer holds the admin tag */
const admin_on_mount = ({ ApiNameCamel }: ApiAppData) => `defmodule ${ApiNameCamel}.Admin.OnMount do
  @moduledoc """
  Guards the admin LiveDashboard on every mount, including the websocket reconnect the router
  plugs never see: only a user who still holds the app-wide admin tag stays.

  The UI signs in with the access cookie, which the websocket cannot read, so the router's
  \`:admin\` pipeline (as a plug) puts the checked user's id in the signed session for the mount.

  \`:admins_only\` also refuses the mount of everyone else, for a dashboard that is admins' only.

  ## Examples

      plug(${ApiNameCamel}.Admin.OnMount)
      live_dashboard("/dashboard", on_mount: [${ApiNameCamel}.Admin.OnMount])
  """
  @behaviour Plug

  alias ${ApiNameCamel}.{Accounts, Admin}
  alias ${ApiNameCamel}.Accounts.User

  @key "admin_user_id"

  @impl Plug
  def init(opts), do: opts

  @impl Plug
  def call(%{assigns: %{current_user: %User{id: id}}} = conn, _opts),
    do: Plug.Conn.put_session(conn, @key, id)

  def call(conn, _opts), do: Plug.Conn.delete_session(conn, @key)

  def on_mount(:default, _params, session, socket) do
    user = session |> Map.get(@key) |> Accounts.find_user()
    {:cont, Phoenix.Component.assign(socket, admin?: Admin.admin?(user), admin_user: user)}
  end

  def on_mount(:admins_only, params, session, socket) do
    case on_mount(:default, params, session, socket) do
      {:cont, %{assigns: %{admin?: true}} = socket} -> {:cont, socket}
      {:cont, socket} -> {:halt, Phoenix.LiveView.redirect(socket, to: "/admin")}
    end
  end
end
`;

/** The LiveDashboard page that holds the tabs, or a sign-in form for anyone else */
const admin_dashboard_page = ({
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.Admin.DashboardPage do
  @moduledoc """
  The Admin page of the LiveDashboard, with a tab each for users, accounts and invitations. This
  page holds the state and answers the events; the tabs render below the nav bar, whose own slots do
  not update after an event. The actions live in \`${ApiNameCamel}.Admin\`, \`${ApiNameCamel}.Admin.Locks\`,
  \`${ApiNameCamel}.Admin.Roles\` and \`${ApiNameCamel}.Admin.AccountTree\`.

  Every event checks again that the viewer still is an admin, so an open page stops working as
  soon as they lose the tag or are locked.

  ## Examples

      live_dashboard("/dashboard", additional_pages: [admin: ${ApiNameCamel}.Admin.DashboardPage])
  """
  use Phoenix.LiveDashboard.PageBuilder

  alias ${ApiNameCamel}.{Accounts, Admin}
  alias ${ApiNameCamel}.Admin.{AccountsTab, AccountTree, InvitationsTab, Locks, Roles, SignIn, UsersTab}

  @lists [:users, :accounts, :invitations]

  @impl true
  def menu_link(_session, _capabilities), do: {:ok, "Admin"}

  @impl true
  def mount(_params, _session, socket) do
    socket =
      assign(socket,
        user_query: "",
        selected: nil,
        account_query: "",
        account: nil,
        parent_query: "",
        parents: [],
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

    {:ok,
     if(socket.assigns[:admin?], do: Enum.reduce(@lists, socket, &load(&2, &1)), else: socket)}
  end

  defp load(socket, list) do
    {rows, total} = fetch(socket.assigns, list)
    assign(socket, [{list, rows}, {:"#{list}_total", total}])
  end

  defp fetch(%{user_query: q, users_page: page}, :users), do: Admin.search_users(q, page)

  defp fetch(%{account_query: q, accounts_page: page}, :accounts),
    do: Admin.search_accounts(q, page)

  defp fetch(%{invitations_page: page}, :invitations), do: Admin.pending_invitations(page)

  @impl true
  def handle_event(event, params, socket) do
    viewer = socket.assigns[:admin_user]
    admin = viewer && Accounts.find_user(viewer.id)

    if Admin.admin?(admin),
      do: {:noreply, event(event, params, assign(socket, admin_user: admin))},
      else: {:noreply, assign(socket, admin?: false)}
  end

  defp event("search_users", %{"q" => q}, socket),
    do: socket |> assign(user_query: q, users_page: 0) |> load(:users)

  defp event("search_accounts", %{"q" => q}, socket),
    do: socket |> assign(account_query: q, accounts_page: 0) |> load(:accounts)

  defp event(
         "search_parents",
         %{"q" => q},
         %{assigns: %{account: %{account: %{id: id}}}} = socket
       ),
       do: assign(socket, parent_query: q, parents: AccountTree.parents(id, q))

  defp event("page", %{"list" => "children", "to" => to}, %{assigns: %{account: shown}} = socket),
    do: assign(socket, account: AccountTree.details(shown.account.id, String.to_integer(to)))

  defp event("page", %{"list" => name, "to" => to}, socket) do
    list = Enum.find(@lists, &(to_string(&1) == name))
    socket |> assign(:"#{list}_page", String.to_integer(to)) |> load(list)
  end

  defp event("select_user", %{"id" => id}, socket),
    do: socket |> assign(notice: nil) |> show_user(id)

  defp event("select_account", %{"id" => id}, socket),
    do: socket |> assign(notice: nil, parent_query: "", parents: []) |> show_account(id)

  defp event("lock_user", %{"id" => id}, socket),
    do: socket.assigns.admin_user |> Locks.lock_user(id) |> user_done(socket, id, "User locked")

  defp event("unlock_user", %{"id" => id}, socket),
    do: id |> Locks.unlock_user() |> user_done(socket, id, "User unlocked")

  defp event("set_app_tag", %{"id" => id, "tag" => tag, "on" => on}, socket),
    do:
      socket.assigns.admin_user
      |> Roles.set_app_tag(id, tag, on == "true")
      |> user_done(socket, id, "Access saved")

  defp event("reset_two_factor", %{"id" => id}, socket),
    do: id |> Admin.reset_two_factor() |> user_done(socket, id, "Two-factor reset")

  defp event("revoke_sessions", %{"id" => id}, socket),
    do: id |> Admin.revoke_sessions() |> user_done(socket, id, "Signed out of every session")

  defp event("revoke_session", %{"family" => family, "id" => id}, socket),
    do: family |> Admin.revoke_session() |> user_done(socket, id, "Session signed out")

  defp event("remove_passkey", %{"key" => key, "id" => id}, socket),
    do: id |> Admin.remove_passkey(key) |> user_done(socket, id, "Passkey removed")

  defp event("unlink_provider", %{"token" => token, "id" => id}, socket),
    do: id |> Admin.unlink_provider(token) |> user_done(socket, id, "Provider unlinked")

  defp event("reset_recovery_codes", %{"id" => id}, socket),
    do: id |> Admin.reset_recovery_codes() |> user_done(socket, id, "Recovery codes reset")

  defp event("disable_account", %{"id" => id}, socket),
    do: id |> Locks.set_account_disabled(true) |> account_done(socket, id, "Account disabled")

  defp event("enable_account", %{"id" => id}, socket),
    do: id |> Locks.set_account_disabled(false) |> account_done(socket, id, "Account enabled")

  defp event("move_account", %{"id" => id} = params, socket),
    do: id |> AccountTree.move(params["parent"]) |> account_done(socket, id, "Account moved")

  defp event("set_account_admin", %{"id" => id, "user" => user_id, "on" => on}, socket),
    do:
      id
      |> Roles.set_account_admin(user_id, on == "true")
      |> account_done(socket, id, "Account admin saved")

  defp event("transfer_account", %{"id" => id, "user" => user_id}, socket),
    do: id |> Roles.transfer(user_id) |> account_done(socket, id, "Owner changed")

  defp event("toggle_policy", %{"id" => id, "field" => field, "on" => on}, socket),
    do:
      id
      |> Admin.set_account_policy(policy(field), on == "true")
      |> noted(socket, "Policy saved")
      |> load(:accounts)

  defp event("withdraw_invitation", %{"id" => id}, socket),
    do:
      id
      |> Admin.withdraw_invitation()
      |> noted(socket, "Invitation withdrawn")
      |> load(:invitations)

  defp event("resend_invitation", %{"id" => id}, socket),
    do:
      id
      |> Admin.resend_invitation(socket.assigns.admin_user)
      |> noted(socket, "Invitation resent")
      |> load(:invitations)

  defp policy("require_2fa"), do: :require_2fa
  defp policy("allow_email_codes"), do: :allow_email_codes

  defp show_user(socket, id), do: assign(socket, selected: Admin.user_details(id))
  defp show_account(socket, id), do: assign(socket, account: AccountTree.details(id))

  defp user_done(result, socket, id, message),
    do: result |> noted(socket, message) |> load(:users) |> show_user(id)

  defp account_done(result, socket, id, message),
    do:
      result
      |> noted(socket, message)
      |> assign(parent_query: "", parents: [])
      |> load(:accounts)
      |> show_account(id)

  defp noted({:error, reason}, socket, _message),
    do: assign(socket, notice: "Failed: " <> problem(reason))

  defp noted(_result, socket, message), do: assign(socket, notice: message)

  defp problem(:yourself), do: "you cannot do this to yourself"
  defp problem(:not_an_admin), do: "you are not an admin any more"
  defp problem(:owner), do: "the owner always is an admin"
  defp problem(:not_held_here), do: "they hold it from an account above"
  defp problem(:not_a_member), do: "they do not belong to this account, or it is disabled"
  defp problem(:cycle), do: "an account cannot be beneath itself"
  defp problem(:too_deep), do: "the account tree would get too deep"
  defp problem(reason) when is_atom(reason), do: reason |> to_string() |> String.replace("_", " ")
  defp problem(reason), do: inspect(reason)

  @impl true
  def render(%{admin?: false} = assigns), do: ~H"<SignIn.render />"

  def render(assigns) do
    ~H"""
    <div>
      <div class="d-flex justify-content-between align-items-center mb-3">
        <span>Signed in as {@admin_user.email}</span>
        <form id="admin-sign-out" action="/users/log_out" method="post" phx-update="ignore">
          <input type="hidden" name="_method" value="delete" />
          <input type="hidden" name="_csrf_token" value={Plug.CSRFProtection.get_csrf_token()} />
          <button class="btn btn-outline-secondary btn-sm">Sign out</button>
        </form>
      </div>
      <p :if={@notice} class="alert alert-info">{@notice}</p>

      <.live_nav_bar id="admin-tabs" page={@page}>
        <:item name="users" label="Users"></:item>
        <:item name="accounts" label="Accounts"></:item>
        <:item name="invitations" label="Invitations"></:item>
      </.live_nav_bar>
      {tab(@page.params["nav"], assigns)}
    </div>
    """
  end

  defp tab("accounts", assigns) do
    ~H"""
    <AccountsTab.render
      accounts={@accounts}
      page={@accounts_page}
      total={@accounts_total}
      query={@account_query}
      selected={@account}
      parents={@parents}
      parent_query={@parent_query}
    />
    """
  end

  defp tab("invitations", assigns) do
    ~H"""
    <InvitationsTab.render invitations={@invitations} page={@invitations_page} total={@invitations_total} />
    """
  end

  defp tab(_users, assigns) do
    ~H"""
    <UsersTab.render users={@users} page={@users_page} total={@users_total} query={@user_query} selected={@selected} />
    """
  end
end
`;

/** Tests for the Admin page: who sees it, paging and each action */
const admin_dashboard_test = ({
  AppNameCamel,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.AdminDashboardTest do
  use ${ApiNameCamel}.ConnCase, async: false

  import ${ApiNameCamel}.AuthTestHelpers
  import Phoenix.LiveViewTest

  alias Ecto.Adapters.SQL.Sandbox

  alias ${ApiNameCamel}.{Accounts, Admin, IthibatiHelpers}
  alias ${ApiNameCamel}.Accounts.{
    AccountInvitations,
    Invitation,
    OAuthAccounts,
    Recovery,
    SessionRotation
  }

  @path "/dev/dashboard/admin"

  setup do
    :ok = Sandbox.checkout(${AppNameCamel}.AuthRepo)
    Sandbox.mode(${AppNameCamel}.AuthRepo, {:shared, self()})
    IthibatiHelpers.claim_instance!()
    :ok
  end

  defp invitation(email) do
    %Invitation{}
    |> Invitation.changeset(%{"email" => email}, addressed: true)
    |> ${AppNameCamel}.AuthRepo.insert!()
  end

  test "each tab shows its own tools", %{conn: conn} do
    conn = browser(conn, app_admin())

    shows = %{
      "users" => "Users",
      "accounts" => "Accounts",
      "invitations" => "Pending invitations"
    }

    for {tab, title} <- shows do
      {:ok, _view, html} = live(conn, "#{@path}?nav=#{tab}")
      assert html =~ ~s(<h5 class="card-title">#{title})
    end
  end

  test "a visitor gets the sign-in form, not the tools", %{conn: conn} do
    html = conn |> get(@path) |> html_response(200)
    assert html =~ "Sign in as an admin"
    refute html =~ "admin-tabs"
  end

  test "a signed-in user without the admin tag gets the sign-in form", %{conn: conn} do
    {:ok, _view, html} = conn |> browser(user()) |> live(@path)
    assert html =~ "Sign in as an admin"
    refute html =~ "admin-tabs"
  end

  test "account_admin in an account is not an app admin", %{conn: conn} do
    owner = user()
    account(owner, "Acme")
    {:ok, _view, html} = conn |> browser(owner) |> live(@path)
    refute html =~ "admin-tabs"
  end

  test "a non-admin's events change nothing", %{conn: conn} do
    target = user()
    _token = Accounts.generate_user_session_token(target)
    {:ok, view, _html} = conn |> browser(user()) |> live(@path)
    render_hook(view, "revoke_sessions", %{"id" => target.id})
    assert [_session] = Admin.user_details(target.id).sessions
  end

  test "an admin signed in through the UI's access cookie reaches the live tab" do
    conn = app_admin().email |> log_in() |> recycle() |> get(@path)
    assert html_response(conn, 200) =~ "admin-user-search"
    assert {:ok, _view, html} = conn |> recycle() |> live(@path)
    assert html =~ "Signed in as"
  end

  test "the rest of the dashboard keeps its own links", %{conn: conn} do
    html = conn |> browser(app_admin()) |> get("/dev/dashboard/home") |> html_response(200)
    assert html =~ ~s(href="/dev/dashboard/processes")
    refute html =~ "/admin/dashboard"
    assert conn |> get("/dev/dashboard") |> redirected_to() =~ "/dev/dashboard"
  end

  test "an admin finds a user and signs them out everywhere", %{conn: conn} do
    target = user("target")
    _token = Accounts.generate_user_session_token(target)
    {:ok, view, _html} = conn |> browser(app_admin()) |> live(@path)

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
    {:ok, view, _html} = conn |> browser(app_admin()) |> live(@path)
    view |> element("#admin-user-search") |> render_change(%{q: "pager"})
    assert render(view) =~ "1–10 of 12"
    view |> element("button[phx-value-list=users]", "Next") |> render_click()
    assert render(view) =~ "11–12 of 12"
  end

  test "resending an invitation replaces it and emails the new link" do
    admin = app_admin()
    old = invitation("guest@example.com")
    assert {:ok, _email} = Admin.resend_invitation(old.id, admin)
    {[fresh], 1} = Admin.pending_invitations()
    assert fresh.email == "guest@example.com"
    refute fresh.id == old.id
  end

  test "resending keeps an invitation in its account, and the old one when no new one can be made" do
    [admin, owner] = [app_admin(), user()]
    account = account(owner, "Team")
    invite = &AccountInvitations.invite(account, owner, %{"email" => &1})
    {:ok, old} = invite.("team@example.com")
    assert {:ok, _email} = Admin.resend_invitation(old.id, admin)
    assert [%{account_id: id}] = AccountInvitations.pending(account.id)
    assert id == account.id

    joined = user()
    {:ok, late} = invite.(joined.email)
    {:ok, _member} = Accounts.add_account_member(account, joined)
    assert {:error, :already_member} = Admin.resend_invitation(late.id, admin)
    assert late.id in Enum.map(AccountInvitations.pending(account.id), & &1.id)

    {:ok, i} = invite.("click@example.com")
    {:ok, view, _html} = live(browser(build_conn(), admin), "#{@path}?nav=invitations")
    view |> element(~s([phx-click="resend_invitation"][phx-value-id="#{i.id}"])) |> render_click()
    fresh = Enum.find(AccountInvitations.pending(account.id), &(&1.email == i.email))
    refute fresh.id == i.id
    view |> element(~s([phx-click="withdraw_invitation"][phx-value-id="#{fresh.id}"])) |> render_click()
    refute fresh.id in Enum.map(AccountInvitations.pending(account.id), & &1.id)
  end

  test "resetting recovery codes issues a fresh full set" do
    target = user()
    assert [_ | _] = Admin.reset_recovery_codes(target.id)
    assert Admin.user_details(target.id).recovery_codes == Recovery.count()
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

    assert {:ok, %{allow_email_codes: false}} =
             Admin.set_account_policy(account.id, :allow_email_codes, false)
  end

  test "an admin unlinks a user's provider" do
    target = user()
    profile = %{"id" => 7, "email" => target.email}

    {:ok, token} =
      OAuthAccounts.link(target, "github", profile, %{"access_token" => "t"})

    assert {:ok, _token} = Admin.unlink_provider(target.id, token.id)
    assert [] == Admin.user_details(target.id).providers
  end

  test "missing rows answer not_found" do
    id = Ecto.UUID.generate()
    assert {:error, :not_found} = Admin.revoke_sessions(id)
    assert {:error, :not_found} = Admin.withdraw_invitation(id)
    assert {:error, :not_found} = Admin.resend_invitation(id, app_admin())
    assert {:error, :not_found} = Admin.reset_recovery_codes(id)
    assert {:error, :not_found} = Admin.set_account_policy(id, :require_2fa, true)
  end
end
`;

/** Writes the Admin context, its mount guard, the page and their tests */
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
