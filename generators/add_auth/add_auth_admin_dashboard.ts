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
import { PAGE_SIZE } from "./admin_log_limits";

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
      ${ApiNameCamel}.Admin.revoke_sessions(user_id, by: admin, reason: "Lost laptop")

  Every change takes the options of \`${ApiNameCamel}.Accounts.AdminLog.record/3\`, which logs it and emails
  whoever it affects.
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
    AdminLog,
    ApiToken,
    Invitation,
    OAuthAccounts,
    Recovery,
    SessionRotation,
    TwoFactor,
    User,
    UserNotifier
  }

  alias Ithibati.Identity.{Invitations, Passkeys, RecoveryCodes, Sessions}

  @limit ${PAGE_SIZE}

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
      providers: OAuthAccounts.list(user),
      confirmation: confirmation(user)
    }

  defp confirmation(%User{confirmed_at: nil}),
    do: if(TwoFactor.email_available?(), do: :can_send, else: :email_off)

  defp confirmation(_confirmed), do: :already_confirmed

  defp sessions(%User{id: id}) do
    from(r in SessionRotation,
      join: s in Ithibati.Session,
      on: s.token_hash == r.token_hash,
      where: r.user_id == ^id and is_nil(r.consumed_at),
      order_by: [desc: r.inserted_at]
    )
    |> Repo.all()
  end

  @doc "Makes a change to the user as an app admin, logged with its reason. The change gets the user as stored now."
  def change_user(user_id, action, opts, change) do
    with_user(user_id, fn user ->
      opts = Keyword.merge(opts, as: :app_admin, target: user)
      AdminLog.record(action, opts, &change.(&1.target))
    end)
  end

  @doc "Signs the user out of every session."
  def revoke_sessions(user_id, opts) do
    change_user(user_id, :sessions_revoked, disconnecting(opts), fn user ->
      digests = Sessions.revoke_all(user)
      Accounts.unless_same(digests, digests == [], %{sessions: length(digests)})
    end)
  end

  defp disconnecting(opts), do: Keyword.put(opts, :after, &Accounts.disconnect_sessions/1)

  @doc "Signs out one of the user's session families and disconnects its sockets."
  def revoke_session(user_id, family_id, opts) do
    change_user(user_id, :session_revoked, disconnecting(opts), fn %{id: id} ->
      theirs = from(r in SessionRotation, where: r.family_id == ^family_id and r.user_id == ^id)

      if Repo.exists?(theirs),
        do: {:ok, SessionRotation.revoke_family(family_id)},
        else: {:error, :not_found}
    end)
  end

  @doc "Removes a user's passkey, even the last one: they keep recovery codes and their password."
  def remove_passkey(user_id, key_id, opts) do
    change_user(user_id, :passkey_removed, opts, fn user ->
      key = user |> Passkeys.list_keys() |> Enum.find(&(&1.id == key_id))

      with {:ok, removed} <- Passkeys.delete_key(user, key_id, last: :allow),
           do: {:ok, removed, %{label: key && key.label}}
    end)
  end

  @doc "Unlinks one of a user's sign-in providers."
  def unlink_provider(user_id, token_id, opts) do
    change_user(user_id, :provider_unlinked, opts, fn user ->
      with {:ok, token} <- OAuthAccounts.unlink(user, token_id),
           do: {:ok, token, %{provider: token.provider}}
    end)
  end

  @doc "One page of invitations not yet accepted, newest first, and how many there are: {rows, total}."
  def pending_invitations(page \\\\ 0),
    do:
      Invitations.pending_query()
      |> exclude(:order_by)
      |> order_by(desc: :inserted_at)
      |> paged(page)

  @doc "Withdraws a pending invitation."
  def withdraw_invitation(id, opts),
    do: with_row(Invitation, id, &AccountInvitations.withdraw(&1, Keyword.put(opts, :as, :app_admin)))

  @doc """
  Withdraws a pending invitation and emails a fresh link to the same address, from the admin. One
  into an account stays one. When no fresh one can be made, the old one stays.
  """
  def resend_invitation(id, opts),
    do: with_row(Invitation, id, &resend(&1, Keyword.put(opts, :as, :app_admin)))

  defp resend(old, opts) do
    with {:ok, fresh} <- AccountInvitations.replace(old, opts) do
      %{account: account} = Repo.preload(fresh, :account)

      UserNotifier.deliver_invitation(
        fresh.email,
        UIUrl.link(%Plug.Conn{}, "invite", fresh.token),
        opts[:by].email,
        fresh.note,
        account && account.name
      )
    end
  end

  @doc """
  Emails an unconfirmed user a fresh confirmation link. Confirming stays optional: without it they
  sign in as before, unless the server requires two-factor. Refused while email is off. It is
  logged, but sends no second email about the change.
  """
  def resend_confirmation(user_id, opts) do
    with {:ok, user} <- log_confirmation(user_id, Keyword.put(opts, :affected, fn _rows -> [] end)) do
      Accounts.deliver_user_confirmation_instructions(user, &UIUrl.link(%Plug.Conn{}, "confirm", &1))
    end
  end

  defp log_confirmation(user_id, opts) do
    change_user(user_id, :confirmation_resent, opts, fn user ->
      case confirmation(user) do
        :can_send -> {:ok, user}
        reason -> {:error, reason}
      end
    end)
  end

  @doc "Invalidates a user's recovery codes by issuing a new set nobody sees; the user makes their own set in settings."
  def reset_recovery_codes(user_id, opts) do
    change_user(user_id, :recovery_codes_reset, opts, fn user ->
      _unseen = RecoveryCodes.regenerate(user, count: Recovery.count())
      {:ok, user}
    end)
  end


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
  def set_account_policy(account_id, field, enabled, opts)
      when field in [:require_2fa, :allow_email_codes] do
    opts = Keyword.put(opts, :as, :app_admin)
    with_row(Account, account_id, &TwoFactor.set_account_security(&1, %{field => enabled}, opts))
  end

  @doc "Clears the user's two-factor methods and requirement, then signs them out everywhere."
  def reset_two_factor(user_id, opts) do
    change_user(user_id, :two_factor_reset, disconnecting(opts), fn user ->
      with {:ok, user} <- TwoFactor.reset(user), do: {:ok, Sessions.revoke_all(user)}
    end)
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
  The Admin page of the LiveDashboard, with a tab each for users, accounts, invitations, appeals and
  the admin log. This
  page holds the state and answers the events; the tabs render below the nav bar, whose own slots do
  not update after an event. The actions live in \`${ApiNameCamel}.Admin\`, \`${ApiNameCamel}.Admin.Locks\`,
  \`${ApiNameCamel}.Admin.Roles\` and \`${ApiNameCamel}.Admin.AccountTree\`.

  A button that changes something asks for a reason first: it sends \`ask\` with the event it is for,
  and the form sends \`confirm_change\`. The contexts refuse a change without one, however it is sent.

  Every event checks again that the viewer still is an admin, so an open page stops working as
  soon as they lose the tag or are locked.

  ## Examples

      live_dashboard("/dashboard", additional_pages: [admin: ${ApiNameCamel}.Admin.DashboardPage])
  """
  use Phoenix.LiveDashboard.PageBuilder

  import ${ApiNameCamel}.Admin.Components, only: [reason_form: 1, words: 1]

  alias ${ApiNameCamel}.{Accounts, Admin}
  alias ${ApiNameCamel}.Accounts.{AdminLog, Appeals}

  alias ${ApiNameCamel}.Admin.{
    AccountsTab,
    AccountTree,
    AppealsTab,
    InvitationsTab,
    Locks,
    LogsTab,
    Roles,
    SignIn,
    UsersTab
  }

  @lists [:users, :accounts, :invitations, :appeals, :logs]
  @changes ~w(lock_user unlock_user set_app_tag reset_two_factor revoke_sessions revoke_session
              remove_passkey unlink_provider reset_recovery_codes disable_account enable_account
              move_account set_account_admin transfer_account toggle_policy withdraw_invitation
              resend_invitation resend_confirmation reinstate_appeal decline_appeal)

  @doc "Every event that changes something, each of which is logged."
  def changes, do: @changes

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
        invitations_page: 0,
        appeals: [],
        appeals_total: 0,
        appeals_page: 0,
        log_query: "",
        logs: [],
        logs_total: 0,
        logs_page: 0,
        asking: nil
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
  defp fetch(%{appeals_page: page}, :appeals), do: Appeals.page(page)
  defp fetch(%{log_query: q, logs_page: page}, :logs), do: AdminLog.page(q, page)

  @impl true
  def handle_event(event, params, socket) do
    viewer = socket.assigns[:admin_user]
    admin = viewer && Accounts.find_user(viewer.id)

    if Admin.admin?(admin),
      do: {:noreply, event(event, params, assign(socket, admin_user: admin))},
      else: {:noreply, assign(socket, admin?: false)}
  end

  defp event("ask", %{"event" => event, "ask" => text} = params, socket) when event in @changes do
    asking = %{
      event: event,
      params: Map.drop(params, ~w(event ask optional)),
      text: text,
      optional: params["optional"] == "true",
      reason: nil,
      problem: nil
    }

    assign(socket, asking: asking, notice: nil)
  end

  defp event("cancel_change", _params, socket), do: assign(socket, asking: nil)

  defp event(
         "confirm_change",
         %{"reason" => reason},
         %{assigns: %{asking: %{event: event, params: params} = asking}} = socket
       ) do
    socket = assign(socket, asking: %{asking | reason: reason})
    event(event, Map.put(params, "reason", reason), socket)
  end

  defp event("confirm_change", _params, socket), do: socket

  defp event("search_logs", %{"q" => q}, socket),
    do: socket |> assign(log_query: q, logs_page: 0) |> load(:logs)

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

  defp event("lock_user", %{"id" => id} = params, socket),
    do: id |> Locks.lock_user(by(socket, params)) |> user_done(socket, id, "User locked")

  defp event("unlock_user", %{"id" => id} = params, socket),
    do: id |> Locks.unlock_user(by(socket, params)) |> user_done(socket, id, "User unlocked")

  defp event("set_app_tag", %{"id" => id, "tag" => tag, "on" => on} = params, socket),
    do:
      id
      |> Roles.set_app_tag(tag, on == "true", by(socket, params))
      |> user_done(socket, id, "Access saved")

  defp event("reset_two_factor", %{"id" => id} = params, socket),
    do: id |> Admin.reset_two_factor(by(socket, params)) |> user_done(socket, id, "Two-factor reset")

  defp event("revoke_sessions", %{"id" => id} = params, socket),
    do:
      id
      |> Admin.revoke_sessions(by(socket, params))
      |> user_done(socket, id, "Signed out of every session")

  defp event("revoke_session", %{"family" => family, "id" => id} = params, socket),
    do:
      id
      |> Admin.revoke_session(family, by(socket, params))
      |> user_done(socket, id, "Session signed out")

  defp event("remove_passkey", %{"key" => key, "id" => id} = params, socket),
    do:
      id
      |> Admin.remove_passkey(key, by(socket, params))
      |> user_done(socket, id, "Passkey removed")

  defp event("unlink_provider", %{"token" => token, "id" => id} = params, socket),
    do:
      id
      |> Admin.unlink_provider(token, by(socket, params))
      |> user_done(socket, id, "Provider unlinked")

  defp event("resend_confirmation", %{"id" => id} = params, socket),
    do:
      id
      |> Admin.resend_confirmation(by(socket, params))
      |> user_done(socket, id, "Confirmation email sent")

  defp event("reset_recovery_codes", %{"id" => id} = params, socket),
    do:
      id
      |> Admin.reset_recovery_codes(by(socket, params))
      |> user_done(socket, id, "Recovery codes reset")

  defp event("disable_account", %{"id" => id} = params, socket),
    do:
      id
      |> Locks.set_account_disabled(true, by(socket, params))
      |> account_done(socket, id, "Account disabled")

  defp event("enable_account", %{"id" => id} = params, socket),
    do:
      id
      |> Locks.set_account_disabled(false, by(socket, params))
      |> account_done(socket, id, "Account enabled")

  defp event("move_account", %{"id" => id} = params, socket),
    do:
      id
      |> AccountTree.move(params["parent"], by(socket, params))
      |> account_done(socket, id, "Account moved")

  defp event("set_account_admin", %{"id" => id, "user" => user_id, "on" => on} = params, socket),
    do:
      id
      |> Roles.set_account_admin(user_id, on == "true", by(socket, params))
      |> account_done(socket, id, "Account admin saved")

  defp event("transfer_account", %{"id" => id, "user" => user_id} = params, socket),
    do:
      id
      |> Roles.transfer(user_id, by(socket, params))
      |> account_done(socket, id, "Owner changed")

  defp event("toggle_policy", %{"id" => id, "field" => field, "on" => on} = params, socket),
    do:
      id
      |> Admin.set_account_policy(policy(field), on == "true", by(socket, params))
      |> noted(socket, "Policy saved")
      |> load(:accounts)

  defp event("withdraw_invitation", %{"id" => id} = params, socket),
    do:
      id
      |> Admin.withdraw_invitation(by(socket, params))
      |> noted(socket, "Invitation withdrawn")
      |> load(:invitations)

  defp event("resend_invitation", %{"id" => id} = params, socket),
    do:
      id
      |> Admin.resend_invitation(by(socket, params))
      |> noted(socket, "Invitation resent")
      |> load(:invitations)

  defp event("reinstate_appeal", params, socket),
    do: decide(:reinstate, params, socket, "Reinstated")

  defp event("decline_appeal", params, socket),
    do: decide(:decline, params, socket, "Appeal declined")

  defp decide(decision, %{"id" => id} = params, socket, message) do
    opts = Keyword.put(by(socket, params), :as, :app_admin)
    done = id |> Appeals.decide(decision, opts) |> noted(socket, message)
    Enum.reduce([:appeals, :users, :accounts], done, &load(&2, &1))
  end

  defp by(%{assigns: %{admin_user: admin}}, params), do: [by: admin, reason: params["reason"]]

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

  defp noted({:error, reason}, %{assigns: %{asking: %{} = asking}} = socket, _message),
    do: assign(socket, asking: %{asking | problem: "Failed: " <> problem(reason)})

  defp noted({:error, reason}, socket, _message),
    do: assign(socket, notice: "Failed: " <> problem(reason))

  defp noted(_result, socket, message),
    do: socket |> assign(notice: message, asking: nil) |> load(:logs)

  defp problem(:reason_required), do: "give a reason, as this affects someone else"
  defp problem(:own_appeal), do: "someone else has to decide your own appeal"
  defp problem(:yourself), do: "you cannot do this to yourself"
  defp problem(:not_an_admin), do: "you are not an admin any more"
  defp problem(:owner), do: "the owner always is an admin"
  defp problem(:not_held_here), do: "they hold it from an account above"
  defp problem(:not_a_member), do: "they do not belong to this account, or it is disabled"
  defp problem(:already_confirmed), do: "their email is confirmed already"
  defp problem(:email_off), do: "email is not set up on this server"
  defp problem(:cycle), do: "an account cannot be beneath itself"
  defp problem(:too_deep), do: "the account tree would get too deep"
  defp problem(reason) when is_atom(reason), do: words(reason)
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
      <.reason_form :if={@asking} asking={@asking} />

      <.live_nav_bar id="admin-tabs" page={@page}>
        <:item name="users" label="Users"></:item>
        <:item name="accounts" label="Accounts"></:item>
        <:item name="invitations" label="Invitations"></:item>
        <:item name="appeals" label="Appeals"></:item>
        <:item name="logs" label="Logs"></:item>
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

  defp tab("appeals", assigns) do
    ~H"""
    <AppealsTab.render appeals={@appeals} page={@appeals_page} total={@appeals_total} />
    """
  end

  defp tab("logs", assigns) do
    ~H"""
    <LogsTab.render logs={@logs} page={@logs_page} total={@logs_total} query={@log_query} />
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
  AppNameSnake,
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

    view |> element("#admin-user button", "Sign out everywhere") |> render_click() |> give_reason(view)
    assert view |> element("#admin-user") |> render() =~ "Sessions (0)"
  end

  test "an admin opens a user who has a passkey", %{conn: conn} do
    target = user("keyed")
    key = %{key_id: "k", public_key: "p", label: "Laptop"}
    {:ok, _key} = Ithibati.Identity.Passkeys.add_key(target, key)
    {:ok, view, _html} = conn |> browser(app_admin()) |> live(@path)

    view |> element("#admin-user-search") |> render_change(%{q: target.email})
    view |> element("tr[phx-value-id='#{target.id}']") |> render_click()
    assert view |> element("#admin-user") |> render() =~ "Laptop"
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
    assert {:ok, _email} = Admin.resend_invitation(old.id, by(admin))
    {[fresh], 1} = Admin.pending_invitations()
    assert fresh.email == "guest@example.com"
    refute fresh.id == old.id
  end

  test "resending keeps an invitation in its account, and the old one when no new one can be made" do
    [admin, owner] = [app_admin(), user()]
    account = account(owner, "Team")
    invite = &AccountInvitations.invite(account, %{"email" => &1}, by(owner))
    {:ok, old} = invite.("team@example.com")
    assert {:ok, _email} = Admin.resend_invitation(old.id, by(admin))
    assert [%{account_id: id}] = AccountInvitations.pending(account.id)
    assert id == account.id

    joined = user()
    {:ok, late} = invite.(joined.email)
    {:ok, _member} = Accounts.add_account_member(account, joined, by())
    assert {:error, :already_member} = Admin.resend_invitation(late.id, by(admin))
    assert late.id in Enum.map(AccountInvitations.pending(account.id), & &1.id)

    {:ok, i} = invite.("click@example.com")
    {:ok, view, _html} = live(browser(build_conn(), admin), "#{@path}?nav=invitations")
    view
    |> element(~s([phx-value-event="resend_invitation"][phx-value-id="#{i.id}"]))
    |> render_click()
    |> give_reason(view)

    fresh = Enum.find(AccountInvitations.pending(account.id), &(&1.email == i.email))
    refute fresh.id == i.id

    view
    |> element(~s([phx-value-event="withdraw_invitation"][phx-value-id="#{fresh.id}"]))
    |> render_click()
    |> give_reason(view)

    refute fresh.id in Enum.map(AccountInvitations.pending(account.id), & &1.id)
  end

  describe "resending a confirmation email" do
    setup do
      {:ok, admin: app_admin(), target: user()}
    end

    test "from the page sends a link that confirms them, and is logged", context do
      %{conn: conn, admin: admin, target: target} = context
      {:ok, view, _html} = conn |> browser(admin) |> live(@path)
      render_hook(view, "select_user", %{"id" => target.id})
      view |> element("#admin-user button", "Resend confirmation") |> render_click()
      asked = view |> element("#admin-reason") |> render()
      assert asked =~ "Reason (optional)"
      assert asked =~ "Kept in the admin log"
      html = view |> element("#admin-reason") |> render_submit(%{reason: ""})
      assert html =~ "Confirmation email sent"

      email = target.email
      assert_receive {:email, %{subject: "Confirm your account", to: [{_name, ^email}]} = sent}
      [_link, token] = Regex.run(~r/[?&]confirm=([\\w-]+)/, sent.text_body)
      assert {:ok, %{confirmed_at: %DateTime{}}} = Accounts.confirm_user(token)

      {[log], 1} = Accounts.AdminLog.page(email)
      assert {log.action, log.actor_id, log.reason} == {"confirmation_resent", admin.id, nil}
      Accounts.NoticeMailer.sweep()
      refute_receive {:email, %{subject: "Your account was changed"}}, 50

      html = render_hook(view, "select_user", %{"id" => target.id})
      refute html =~ "Resend confirmation"
      assert {:error, :already_confirmed} = Admin.resend_confirmation(target.id, by(admin))
    end

    test "is not offered, and refused unlogged, while email is off", context do
      %{conn: conn, admin: admin, target: target} = context
      email = Application.get_env(:${AppNameSnake}, :email, [])
      on_exit(fn -> Application.put_env(:${AppNameSnake}, :email, email) end)
      Application.put_env(:${AppNameSnake}, :email, Keyword.put(email, :enabled, false))

      {:ok, view, _html} = conn |> browser(admin) |> live(@path)
      html = render_hook(view, "select_user", %{"id" => target.id})
      refute html =~ "Resend confirmation"
      html = render_hook(view, "resend_confirmation", %{"id" => target.id})
      assert html =~ "email is not set up"
      refute_receive {:email, %{subject: "Confirm your account"}}, 50
      assert {[], 0} = Accounts.AdminLog.page(target.email)
    end

    test "is optional: an unconfirmed user still signs in", %{target: target} do
      assert target.email |> log_in() |> json_response(200)
      assert %{confirmed_at: nil} = Accounts.find_user(target.id)
    end
  end

  test "resetting recovery codes issues a fresh full set" do
    target = user()
    assert {:ok, _user} = Admin.reset_recovery_codes(target.id, by())
    assert Admin.user_details(target.id).recovery_codes == Recovery.count()
  end

  test "revoke_session signs out one family" do
    target = user()
    _token = Accounts.generate_user_session_token(target)
    [%{family_id: family}] = Admin.user_details(target.id).sessions
    {:ok, _digests} = Admin.revoke_session(target.id, family, by())
    assert [] == Admin.user_details(target.id).sessions
    refute ${AppNameCamel}.AuthRepo.get_by(SessionRotation, family_id: family)
  end

  test "an admin sets an account's 2FA policy" do
    account = account(user(), "Policy")
    assert {:ok, %{require_2fa: true}} = Admin.set_account_policy(account.id, :require_2fa, true, by())

    assert {:ok, %{allow_email_codes: false}} =
             Admin.set_account_policy(account.id, :allow_email_codes, false, by())
  end

  test "an admin unlinks a user's provider" do
    target = user()
    profile = %{"id" => 7, "email" => target.email}

    {:ok, token} =
      OAuthAccounts.link(target, "github", profile, %{"access_token" => "t"})

    assert {:ok, _token} = Admin.unlink_provider(target.id, token.id, by())
    assert [] == Admin.user_details(target.id).providers
  end

  test "missing rows answer not_found" do
    id = Ecto.UUID.generate()
    assert {:error, :not_found} = Admin.revoke_sessions(id, by())
    assert {:error, :not_found} = Admin.withdraw_invitation(id, by())
    assert {:error, :not_found} = Admin.resend_invitation(id, by(app_admin()))
    assert {:error, :not_found} = Admin.resend_confirmation(id, by(app_admin()))
    assert {:error, :not_found} = Admin.reset_recovery_codes(id, by())
    assert {:error, :not_found} = Admin.set_account_policy(id, :require_2fa, true, by())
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
