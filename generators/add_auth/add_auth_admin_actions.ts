/**
 * Writes what an app admin can change from the Admin page (locks, disabled accounts, roles, the account
 * tree), the gate on it outside dev, the /admin route's controller, the columns they need and their tests.
 *
 * @module generators/add_auth/add_auth_admin_actions
 * @example
 * ```ts
 * import { add_auth_admin_actions } from "@/generators/add_auth/add_auth_admin_actions";
 * await add_auth_admin_actions(apiAppData);
 * ```
 */
import { join } from "@/utils/path";
import { generateFiles } from "..";
import { ApiAppData } from "../add_api";
import { migrationFilename } from "./add_auth_migration";

/** Locks users and disables accounts */
const admin_locks = ({
  AppNameCamel,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.Admin.Locks do
  @moduledoc """
  Locks users out of signing in, and disables accounts together with everything beneath them.

  A lock ends every session and refuses new sign-ins and refreshes. An access token an API app
  already accepted lasts until it expires (see \`${ApiNameCamel}.Accounts.ApiToken.ttl/0\`).

  ## Examples

      ${ApiNameCamel}.Admin.Locks.lock_user(user_id, by: admin, reason: "Spam")
      ${ApiNameCamel}.Admin.Locks.unlock_user(user_id, by: admin, reason: "It was not them")
      ${ApiNameCamel}.Admin.Locks.set_account_disabled(account_id, true, by: admin, reason: "Unpaid")

  They take the options of \`${ApiNameCamel}.Accounts.AdminLog.record/3\`. Whoever is locked, or in a disabled
  account, can appeal, see \`${ApiNameCamel}.Accounts.Appeals\`.
  """
  alias ${ApiNameCamel}.{Accounts, Admin}
  alias ${ApiNameCamel}.Accounts.{Account, AdminLog, SignInLockout, User}
  alias Ithibati.Identity.Sessions

  alias ${AppNameCamel}.AuthRepo, as: Repo

  @doc "Locks the user and signs them out everywhere. Admins cannot lock themselves."
  def lock_user(user_id, opts) do
    opts = Keyword.put(opts, :after, fn {_user, digests} -> Accounts.disconnect_sessions(digests) end)

    with {:ok, {user, _digests}} <-
           Admin.change_user(user_id, :user_locked, opts, &lock(&1, opts[:by])),
         do: {:ok, user}
  end

  defp lock(%User{locked_at: %DateTime{}} = user, _admin), do: {:unchanged, {user, []}}

  defp lock(%User{id: id}, admin) do
    with {:ok, user} <- Admin.guarded(admin, id, &set(&1, :locked_at, now())),
         do: {:ok, {user, Sessions.revoke_all(user)}}
  end

  @doc "Unlocks the user, and clears the failed sign-ins counted against their email."
  def unlock_user(user_id, opts) do
    with {:ok, user} <- Admin.change_user(user_id, :user_unlocked, opts, &unlock/1) do
      user.email |> SignInLockout.keys(nil) |> SignInLockout.succeeded()
      {:ok, user}
    end
  end

  defp unlock(%User{locked_at: nil} = user), do: {:unchanged, user}
  defp unlock(user), do: set(user, :locked_at, nil)

  @doc "Disables the account and everything beneath it, or enables it again, and announces them."
  def set_account_disabled(account_id, disabled?, opts) do
    Admin.with_row(Account, account_id, fn %{id: id} = account ->
      beneath = [id | Accounts.descendant_ids(id)]

      opts =
        Keyword.merge(opts,
          as: :app_admin,
          account: account,
          affected: fn _rows -> Accounts.people(beneath ++ Accounts.ancestor_ids(id)) end,
          after: fn _result -> Accounts.announce_members(beneath) end
        )

      action = if disabled?, do: :account_disabled, else: :account_enabled
      AdminLog.record(action, opts, &set_disabled(&1.account, disabled?))
    end)
  end

  defp set_disabled(%Account{disabled_at: at} = account, disabled?)
       when disabled? == (at != nil),
       do: {:unchanged, account}

  defp set_disabled(account, disabled?), do: set(account, :disabled_at, if(disabled?, do: now()))

  defp set(row, field, value),
    do: row |> Ecto.Changeset.change(%{field => value}) |> Repo.update()

  defp now, do: DateTime.utc_now(:second)
end
`;

/** App tags, account admins and account ownership */
const admin_roles = ({
  AppNameCamel,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.Admin.Roles do
  @moduledoc """
  What a user holds, and changes to it: app tags, account_admin in an account and account ownership.

  ## Examples

      ${ApiNameCamel}.Admin.Roles.app_tags(user)
      ${ApiNameCamel}.Admin.Roles.set_app_tag(user_id, "invitations", true, by: admin, reason: "Runs sign-ups")
      ${ApiNameCamel}.Admin.Roles.set_account_admin(account_id, user_id, true, by: admin, reason: "New lead")
      ${ApiNameCamel}.Admin.Roles.transfer(account_id, user_id, by: admin, reason: "The owner left")

  Changes take the options of \`${ApiNameCamel}.Accounts.AdminLog.record/3\`.
  """
  import Ecto.Query

  alias ${ApiNameCamel}.{Accounts, Admin}
  alias ${ApiNameCamel}.Accounts.{AccessTag, Account, AccountMember, Offers, User, UserAccess}

  alias ${AppNameCamel}.AuthRepo, as: Repo

  @doc "Every app tag, with whether the user holds it (\`held\`) and holds it directly (\`direct\`)."
  def app_tags(%User{} = user) do
    held = Accounts.user_access(user).tags

    direct = direct_tags(user)

    from(t in AccessTag, where: t.scope == :app, order_by: t.name, select: map(t, [:name, :desc]))
    |> Repo.all()
    |> Enum.map(&Map.merge(&1, %{held: &1.name in held, direct: &1.name in direct}))
  end

  @doc "The accounts the user owns or is a direct member of, disabled ones included, with their role."
  def accounts(%User{id: id}) do
    from(a in Account,
      left_join: m in AccountMember,
      on: m.account_id == a.id and m.user_id == ^id,
      where: a.owner_id == ^id or not is_nil(m.id),
      order_by: a.name,
      select: {a, m.role}
    )
    |> Repo.all()
    |> Enum.map(fn {account, role} ->
      %{account: account, role: if(account.owner_id == id, do: "owner", else: role)}
    end)
  end

  @doc "Gives the user an app tag, or takes it. An admin cannot take the admin tag from themselves."
  def set_app_tag(user_id, tag, true, opts) do
    case Repo.get_by(AccessTag, name: tag, scope: :app) do
      nil -> {:error, :unknown_tag}
      _tag -> Admin.change_user(user_id, :app_tag_given, opts, &give_tag(&1, tag, opts))
    end
  end

  def set_app_tag(user_id, tag, false, opts),
    do: Admin.change_user(user_id, :app_tag_taken, opts, &take_tag(&1, tag, opts[:by]))

  defp give_tag(user, tag, opts) do
    held? = tag in direct_tags(user)

    with {:ok, grant} <-
           Accounts.grant_access(user, tag, granted_by: opts[:by], reason: opts[:reason]),
         do: Accounts.unless_same(grant, held?, %{tag: tag})
  end

  defp take_tag(%User{id: id}, "admin", admin),
    do: admin |> Admin.guarded(id, &Accounts.revoke_access(&1, "admin")) |> taken("admin")

  defp take_tag(user, tag, _admin), do: user |> Accounts.revoke_access(tag) |> taken(tag)

  defp taken({:ok, count}, tag), do: Accounts.unless_same(count, count == 0, %{tag: tag})
  defp taken(error, _tag), do: error

  defp direct_tags(%User{id: id}),
    do:
      Repo.all(
        from(u in UserAccess, where: u.user_id == ^id and is_nil(u.group_id), select: u.tag_id)
      )

  @doc "Makes a member an admin of the account and everything beneath it, or takes that back. The owner stays one."
  def set_account_admin(account_id, user_id, admin?, opts),
    do: with_both(account_id, user_id, &Offers.set_admin(&1, &2, admin?, as_app_admin(opts)))

  @doc "Makes a direct member the account's owner."
  def transfer(account_id, user_id, opts),
    do:
      with_both(
        account_id,
        user_id,
        &Accounts.transfer_account_ownership(&1, &2, as_app_admin(opts))
      )

  defp as_app_admin(opts), do: Keyword.put(opts, :as, :app_admin)

  defp with_both(account_id, user_id, fun) do
    Admin.with_row(Account, account_id, fn account ->
      Admin.with_user(user_id, &fun.(account, &1))
    end)
  end
end
`;

/** One account with its place in the tree, and moving it */
const admin_account_tree = ({
  AppNameCamel,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.Admin.AccountTree do
  @moduledoc """
  One account with its place in the tree and its people, and moving it elsewhere. Unlike
  \`${ApiNameCamel}.Accounts.get_account/2\` it needs no membership, so only the Admin page uses it.

  ## Examples

      ${ApiNameCamel}.Admin.AccountTree.details(account_id)
      ${ApiNameCamel}.Admin.AccountTree.parents(account_id, "acme")
      ${ApiNameCamel}.Admin.AccountTree.move(account_id, nil, by: admin, reason: "Runs on its own now")
  """
  import Ecto.Query

  alias ${ApiNameCamel}.{Accounts, Admin}
  alias ${ApiNameCamel}.Accounts.Account

  alias ${AppNameCamel}.AuthRepo, as: Repo

  @doc "The account, the accounts above it (top first), one page of those right beneath it, and its members; nil when missing."
  def details(id, page \\\\ 0) do
    case Repo.get(Account, id) do
      nil -> nil
      account -> describe(account, page)
    end
  end

  defp describe(%Account{id: id} = account, page) do
    {children, total} =
      from(a in Account, where: a.parent_account_id == ^id, order_by: a.name) |> Admin.paged(page)

    %{
      account: account,
      above: id |> Accounts.ancestor_ids() |> Enum.reverse() |> in_order(),
      children: children,
      children_total: total,
      children_page: page,
      members: Accounts.list_members(account),
      disabled: Accounts.account_disabled?(id)
    }
  end

  defp in_order(ids) do
    accounts = from(a in Account, where: a.id in ^ids) |> Repo.all() |> Map.new(&{&1.id, &1})
    Enum.map(ids, &accounts[&1])
  end

  @doc "The first page of accounts matching the text that the account could move beneath."
  def parents(id, text) do
    taken = [id | Accounts.descendant_ids(id)]

    {rows, _total} =
      Account
      |> Admin.containing(:name, text)
      |> where([a], a.id not in ^taken)
      |> order_by(:name)
      |> Admin.paged(0)

    rows
  end

  @doc "Moves the account and everything beneath it; nil makes it top-level. Takes the options of \`${ApiNameCamel}.Accounts.AdminLog.record/3\`."
  def move(id, nil, opts), do: Admin.with_row(Account, id, &moved(&1, nil, opts))

  def move(id, parent_id, opts) do
    Admin.with_row(Account, parent_id, fn _parent ->
      Admin.with_row(Account, id, &moved(&1, parent_id, opts))
    end)
  end

  defp moved(account, parent_id, opts),
    do: Accounts.move_account(account, parent_id, Keyword.put(opts, :as, :app_admin))
end
`;

/** Admins only outside dev, with a nonce for the dashboard's inline script */
const admin_gate = ({ ApiNameCamel }: ApiAppData) => `defmodule ${ApiNameCamel}.Admin.Gate do
  @moduledoc """
  Lets only app admins through to the dashboard outside dev: a visitor is sent to the UI to sign in
  and anyone else gets a 403. The page checks again on every mount and event.

  It also allows the dashboard's own inline script through the strict content security policy, by
  a nonce made for each request (\`:csp_nonce\`).

  ## Examples

      pipe_through([:browser, ${ApiNameCamel}.Admin.OnMount, ${ApiNameCamel}.Admin.Gate])
  """
  @behaviour Plug

  import Phoenix.Controller, only: [redirect: 2]
  import Plug.Conn

  alias ${ApiNameCamel}.Accounts.User
  alias ${ApiNameCamel}.{Admin, UIUrl}
  alias ${ApiNameCamel}.Plugs.Deny

  @policy "content-security-policy"

  @impl Plug
  def init(opts), do: opts

  @impl Plug
  def call(%{assigns: %{current_user: %User{} = user}} = conn, _opts) do
    if Admin.admin?(user),
      do: allow_inline_script(conn),
      else: Deny.deny(conn, :forbidden, "Forbidden")
  end

  def call(conn, _opts), do: conn |> redirect(external: UIUrl.origin(conn)) |> halt()

  defp allow_inline_script(conn) do
    nonce = 18 |> :crypto.strong_rand_bytes() |> Base.encode64()

    conn
    |> get_resp_header(@policy)
    |> Enum.reduce(conn, &put_resp_header(&2, @policy, with_nonce(&1, nonce)))
    |> assign(:csp_nonce, nonce)
  end

  defp with_nonce(policy, nonce),
    do: String.replace(policy, "script-src ", "script-src 'nonce-#{nonce}' ")
end
`;

/** /admin, leading to wherever the dashboard is mounted */
const admin_controller = ({
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.AdminController do
  @moduledoc """
  Leads /admin to the Admin page, wherever this environment mounts the dashboard.

  ## Examples

      get("/admin", ${ApiNameCamel}.AdminController, :index)
  """
  use ${ApiNameCamel}, :controller

  @doc "GET /admin: redirects to the dashboard's Admin page."
  @spec index(Plug.Conn.t(), map()) :: Plug.Conn.t()
  def index(conn, _params),
    do: redirect(conn, to: ${ApiNameCamel}.Router.__live_dashboard_prefix__() <> "/admin")
end
`;

/** users.locked_at and accounts.disabled_at */
const add_user_lock_and_account_disable = ({
  AppNameCamel,
}: ApiAppData) => `defmodule ${AppNameCamel}.AuthRepo.Migrations.AddUserLockAndAccountDisable do
  @moduledoc """
  Adds users.locked_at and accounts.disabled_at, set by the Admin page: a locked user cannot sign
  in, and nobody can act in a disabled account or in one beneath it.
  """
  use Ecto.Migration

  def change do
    alter table(:users) do
      add(:locked_at, :utc_datetime)
    end

    alter table(:accounts) do
      add(:disabled_at, :utc_datetime)
    end
  end
end
`;

/** Tests for every admin action and for the sign-ins a lock refuses */
const admin_actions_test = ({
  AppNameCamel,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.AdminActionsTest do
  @moduledoc "What the Admin page changes: locks, disabled accounts, roles, moves and two-factor resets."
  use ${ApiNameCamel}.ConnCase, async: false

  import ${ApiNameCamel}.AuthTestHelpers
  import Phoenix.LiveViewTest

  alias ${ApiNameCamel}.{Accounts, Admin, IthibatiHelpers}
  alias ${ApiNameCamel}.Accounts.{Account, Offers, SignInLockout, TwoFactor, User}
  alias ${ApiNameCamel}.Admin.{AccountTree, Gate, Locks, OnMount, Roles}

  alias ${AppNameCamel}.AuthRepo, as: Repo

  alias Ecto.Adapters.SQL.Sandbox

  @path "/dev/dashboard/admin"

  setup do
    :ok = Sandbox.checkout(Repo)
    Sandbox.mode(Repo, {:shared, self()})
    IthibatiHelpers.claim_instance!()
    {:ok, admin: app_admin()}
  end

  defp open(conn, admin, tab \\\\ "users") do
    {:ok, view, _html} = conn |> browser(admin) |> live("#{@path}?nav=#{tab}")
    view
  end

  defp open_user(conn, admin, user) do
    view = open(conn, admin)
    view |> element("#admin-user-search") |> render_change(%{q: user.email})
    view |> element("tr[phx-value-id='#{user.id}']") |> render_click()
    view
  end

  defp open_account(conn, admin, account) do
    view = open(conn, admin, "accounts")
    render_hook(view, "select_account", %{"id" => account.id})
    view
  end

  defp with_2fa(user),
    do:
      user
      |> Ecto.Changeset.change(
        two_factor_enabled: true,
        totp_secret: NimbleTOTP.secret(),
        totp_enabled_at: DateTime.utc_now(:second)
      )
      |> Repo.update!()

  defp password_grant(user),
    do:
      post(build_conn(), "/api/oauth/token", %{
        grant_type: "password",
        username: user.email,
        password: password()
      })

  defp browser_log_in(user),
    do:
      post(build_conn(), "/users/log_in", %{
        "user" => %{"email" => user.email, "password" => password()}
      })

  describe "outside dev" do
    defp gate(conn, user) do
      conn
      |> Plug.Conn.put_resp_header(
        "content-security-policy",
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'"
      )
      |> Plug.Conn.assign(:current_user, user)
      |> Phoenix.Controller.put_format("html")
      |> Gate.call([])
    end

    test "a visitor goes to the UI", %{conn: conn} do
      conn = gate(conn, nil)
      assert conn.halted
      assert redirected_to(conn) == ${ApiNameCamel}.UIUrl.origin(conn)
    end

    test "a user without the admin tag gets a 403", %{conn: conn} do
      conn = gate(conn, user())
      assert conn.halted
      assert conn.status == 403
    end

    test "a locked admin gets a 403", %{conn: conn, admin: admin} do
      assert gate(conn, %{admin | locked_at: DateTime.utc_now(:second)}).status == 403
    end

    test "an admin passes, with a nonce for scripts only", %{conn: conn, admin: admin} do
      conn = gate(conn, admin)
      refute conn.halted
      [policy] = Plug.Conn.get_resp_header(conn, "content-security-policy")
      assert policy =~ "script-src 'nonce-#{conn.assigns.csp_nonce}' 'self'"
      assert policy =~ "style-src 'self' 'unsafe-inline'"
    end

    test "a dashboard page refuses a lost admin when it reconnects", %{admin: admin} do
      session = %{"admin_user_id" => admin.id}
      mount = &OnMount.on_mount(:admins_only, %{}, session, &1)
      assert {:cont, _socket} = mount.(%Phoenix.LiveView.Socket{})
      {:ok, 1} = Accounts.revoke_access(admin, "admin")
      assert {:halt, %{redirected: {:redirect, _to}}} = mount.(%Phoenix.LiveView.Socket{})
    end

    test "/admin leads to the page", %{conn: conn} do
      assert conn |> get("/admin") |> redirected_to() == @path
    end
  end

  describe "an open page" do
    test "stops when the admin tag is taken", %{conn: conn, admin: admin} do
      target = user()
      view = open(conn, admin)
      {:ok, 1} = Accounts.revoke_access(admin, "admin")
      assert render_hook(view, "lock_user", %{"id" => target.id}) =~ "Sign in as an admin"
      refute Repo.get(User, target.id).locked_at
    end

    test "stops when the admin is locked", %{conn: conn, admin: admin} do
      target = user()
      view = open(conn, admin)
      {:ok, _} = Locks.lock_user(admin.id, by(app_admin()))
      render_hook(view, "lock_user", %{"id" => target.id})
      refute Repo.get(User, target.id).locked_at
    end
  end

  describe "locking a user" do
    test "ends their sessions and refuses every way in", %{conn: conn, admin: admin} do
      target = user()
      token = Accounts.generate_user_session_token(target)
      signed_in = target.email |> log_in() |> recycle()
      view = open_user(conn, admin, target)
      assert view |> element("#admin-user button", "Lock") |> render_click() |> give_reason(view) =~ "User locked"

      refute Accounts.get_user_by_session_token(token)
      assert get(signed_in, "/api/users/security").status in [401, 403]
      assert target.email |> log_in() |> error(403) == "This user is locked"
      assert browser_log_in(target).status == 403
      assert %{"error" => "invalid_grant"} = target |> password_grant() |> json_response(400)

      locked = Repo.get(User, target.id)
      assert {:ok, %{status: 403}} = ${ApiNameCamel}.Passkeys.authenticate(conn, locked)
      assert {:ok, %{status: 403}} = ${ApiNameCamel}.Passkeys.recovered(conn, locked, nil)
    end

    test "stops a two-factor sign-in already under way", %{admin: admin} do
      target = with_2fa(user())
      %{challenge: challenge} = TwoFactor.challenge_payload(target)
      assert {:ok, _user} = TwoFactor.challenged_user(challenge)
      {:ok, _} = Locks.lock_user(target.id, by(admin))

      refused =
        post(build_conn(), "/api/users/log_in/two_factor", %{
          challenge: challenge,
          method: "totp",
          code: NimbleTOTP.verification_code(target.totp_secret)
        })

      assert error(refused, 403) == "This user is locked"
    end

    test "is undone by unlocking, which also clears failed sign-ins", %{conn: conn, admin: admin} do
      target = user()
      {:ok, _} = Locks.lock_user(target.id, by(admin))
      key = ["email:" <> target.email]
      for _ <- 1..50, do: SignInLockout.failed(key)
      view = open_user(conn, admin, target)
      view |> element("#admin-user button", "Unlock") |> render_click() |> give_reason(view)
      refute SignInLockout.locked?(key)
      assert log_in(target.email).status == 200
    end

    test "cannot be done to yourself", %{conn: conn, admin: admin} do
      view = open_user(conn, admin, admin)
      html = view |> element("#admin-user button", "Lock") |> render_click() |> give_reason(view)
      assert html =~ "you cannot do this to yourself"
      refute Repo.get(User, admin.id).locked_at
    end
  end

  describe "disabling an account" do
    defp listed(user, accounts) do
      ids = user |> Accounts.list_accounts() |> Enum.map(& &1.id)
      accounts |> Enum.map(& &1.id) |> Enum.filter(&(&1 in ids))
    end

    setup do
      owner = user()
      top = account(owner, "Top")
      {:ok, owner: owner, top: top, sub: account(owner, "Sub", top)}
    end

    test "covers everything beneath it", %{conn: conn, admin: admin} = context do
      %{owner: owner, top: top, sub: sub} = context
      other = account(owner, "Other")
      view = open_account(conn, admin, top)
      view |> element("#admin-account button", "Disable") |> render_click() |> give_reason(view)

      assert listed(owner, [top, sub, other]) == [other.id]
      refute Accounts.account_member?(sub.id, owner)
      refute Accounts.get_account(owner, top.id)
      assert Accounts.account_disabled?(sub.id)
      refute (owner |> api() |> get("/api/accounts")).resp_body =~ top.id

      view |> element("#admin-account button", "Enable") |> render_click() |> give_reason(view)
      assert Accounts.account_member?(sub.id, owner)
    end

    test "leaves the account above alone", %{owner: owner, top: top, sub: sub} do
      {:ok, _} = Locks.set_account_disabled(sub.id, true, by())
      assert Accounts.account_member?(top.id, owner)
      refute Accounts.account_member?(sub.id, owner)
      assert listed(owner, [top, sub]) == [top.id]
    end

    test "refuses every account route", %{owner: owner, top: top} do
      path = "/api/accounts/#{top.id}"
      assert (owner |> api() |> get(path <> "/members")).status == 200
      assert (owner |> api() |> get(path <> "/security")).status == 200
      assert (owner |> api() |> get(path <> "/access")).status == 200
      {:ok, _} = Locks.set_account_disabled(top.id, true, by())

      for suffix <- ["/members", "/security", "/access"],
          do: assert((owner |> api() |> get(path <> suffix)).status in [403, 404])

      refused = owner |> api() |> put(path <> "/security", %{require_2fa: true})
      assert refused.status in [403, 404]
    end
  end

  describe "the account view" do
    test "walks the tree and moves an account", %{conn: conn, admin: admin} do
      owner = user()
      [a, b] = Enum.map(["Alpha", "Beta"], &account(owner, &1))
      sub = account(owner, "Gamma", a)

      view = open_account(conn, admin, sub)
      assert view |> element("#admin-account-above") |> render() =~ "Alpha"
      assert view |> element("#admin-account-members") |> render() =~ owner.email

      view |> element("#admin-account-parents") |> render_change(%{q: "Beta"})
      view |> element("#admin-account button", "Move here") |> render_click() |> give_reason(view)
      assert Repo.get(Account, sub.id).parent_account_id == b.id

      view |> element("#admin-account button", "Make top-level") |> render_click() |> give_reason(view)
      refute Repo.get(Account, sub.id).parent_account_id

      render_hook(view, "select_account", %{"id" => a.id})
      refute view |> element("#admin-account-children") |> render() =~ "Gamma"
    end

    test "never offers or accepts a move beneath itself", %{conn: conn, admin: admin} do
      owner = user()
      top = account(owner, "Loop top")
      sub = account(owner, "Loop sub", top)
      assert [] == AccountTree.parents(top.id, "Loop")
      view = open_account(conn, admin, top)
      html = render_hook(view, "move_account", %{"id" => top.id, "parent" => sub.id, "reason" => "x"})
      assert html =~ "an account cannot be beneath itself"
    end

    test "refuses a tree deeper than allowed" do
      owner = user()

      deepest =
        Enum.reduce(
          1..Accounts.max_account_depth(),
          nil,
          fn _level, parent -> insert_account(owner, parent) end
        )

      flat = insert_account(owner)
      assert {:error, :too_deep} = AccountTree.move(flat.id, deepest.id, by())
    end
  end

  describe "roles" do
    test "a user's accounts and app tags show", %{conn: conn, admin: admin} do
      owner = user()
      account(owner, "Shown")
      view = open_user(conn, admin, owner)
      accounts = view |> element("#admin-user-accounts") |> render()
      assert accounts =~ "Shown"
      assert accounts =~ "owner"
      assert view |> element("#admin-user-tags") |> render() =~ "admin"
    end

    test "the admin tag is given and taken", %{conn: conn, admin: admin} do
      target = user()
      view = open_user(conn, admin, target)
      button = "#admin-user-tags button[phx-value-tag=admin]"
      view |> element(button, "Give") |> render_click() |> give_reason(view)
      assert Admin.admin?(target)
      view |> element(button, "Remove") |> render_click() |> give_reason(view)
      refute Admin.admin?(target)
    end

    test "the last admin cannot take it from themselves", %{conn: conn, admin: admin} do
      view = open_user(conn, admin, admin)
      html = view |> element("#admin-user-tags button[phx-value-tag=admin]") |> render_click() |> give_reason(view)
      assert html =~ "you cannot do this to yourself"
      assert Admin.admin?(admin)
    end

    test "two admins cannot remove each other", %{admin: admin} do
      other = app_admin()
      assert {:ok, _} = Roles.set_app_tag(other.id, "admin", false, by(admin))
      assert {:error, :not_an_admin} = Roles.set_app_tag(admin.id, "admin", false, by(other))
      assert Admin.admin?(admin)
    end

    test "an account tag is not given app-wide", %{admin: admin} do
      assert {:error, :unknown_tag} = Roles.set_app_tag(user().id, "account_admin", true, by(admin))
    end

    test "account admin is given and taken, and ownership moves", %{conn: conn, admin: admin} do
      owner = user()
      account = account(owner, "Run")
      member = member(account)
      view = open_account(conn, admin, account)
      button = "#admin-account-members button[phx-value-user='#{member.id}']"

      view |> element(button, "Make admin") |> render_click() |> give_reason(view)
      assert Offers.admin?(member, account.id)
      view |> element(button, "Remove admin") |> render_click() |> give_reason(view)
      refute Offers.admin?(member, account.id)
      assert {:error, _reason} = Roles.set_account_admin(account.id, owner.id, false, by())

      view |> element(button, "Make owner") |> render_click() |> give_reason(view)
      assert Repo.get(Account, account.id).owner_id == member.id
    end
  end

  test "resetting two-factor clears the methods and signs out", %{conn: conn, admin: admin} do
    target = with_2fa(user())
    token = Accounts.generate_user_session_token(target)
    view = open_user(conn, admin, target)
    view |> element("#admin-user button", "Reset 2FA") |> render_click() |> give_reason(view)

    fresh = Repo.get(User, target.id)
    refute fresh.two_factor_enabled
    assert TwoFactor.methods(fresh) == []
    refute Accounts.get_user_by_session_token(token)
    refute target.email |> log_in() |> json_response(200) |> Map.has_key?("two_factor")
  end

  describe "the other password sign-ins" do
    test "the browser form does not skip two-factor" do
      conn = browser_log_in(with_2fa(user()))
      assert redirected_to(conn) == ${ApiNameCamel}.UIUrl.origin(conn)
      refute Plug.Conn.get_session(conn, :user_token)
      assert Plug.Conn.get_session(browser_log_in(user()), :user_token)
    end

    test "both honour the sign-in lockout" do
      target = user()
      for _ <- 1..50, do: SignInLockout.failed(["email:" <> target.email])
      assert browser_log_in(target).status == 429
      assert %{"error" => "invalid_grant"} = target |> password_grant() |> json_response(400)
    end

    test "the Swagger grant does not skip two-factor" do
      body = user() |> with_2fa() |> password_grant() |> json_response(400)
      assert body["error_description"] =~ "Two-factor"
    end
  end
end
`;

/** Writes the Admin page's actions, gate, controller, migration and tests */
const add_auth_admin_actions = (appData: ApiAppData) => {
  const { AuthLibDir, AuthTestDir, AuthMigrationsDir } = appData,
    AdminDir = join(AuthLibDir, "admin");

  return generateFiles(
    [
      [AdminDir, "locks.ex", admin_locks(appData)],
      [AdminDir, "roles.ex", admin_roles(appData)],
      [AdminDir, "account_tree.ex", admin_account_tree(appData)],
      [AdminDir, "gate.ex", admin_gate(appData)],
      [join(AuthLibDir, "controllers"), "admin_controller.ex", admin_controller(appData)],
      [
        AuthMigrationsDir,
        migrationFilename(AuthMigrationsDir, "add_user_lock_and_account_disable.exs"),
        add_user_lock_and_account_disable(appData),
      ],
      [AuthTestDir, "admin_actions_test.exs", admin_actions_test(appData)],
    ],
    "add_auth_admin_actions",
  );
};

export { add_auth_admin_actions };
