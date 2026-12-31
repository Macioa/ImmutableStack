/**
 * Writes what the Admin page shows: the users, accounts and invitations tabs, the pieces they
 * share and the sign-in for anyone else.
 *
 * @module generators/add_auth/add_auth_admin_tabs
 * @example
 * ```ts
 * import { add_auth_admin_tabs } from "@/generators/add_auth/add_auth_admin_tabs";
 * await add_auth_admin_tabs(apiAppData);
 * ```
 */
import { join } from "@/utils/path";
import { generateFiles } from "..";
import { ApiAppData } from "../add_api";

/** The panel, scrolling list, pager, search box and action button the tabs share */
const admin_components = ({
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.Admin.Components do
  @moduledoc """
  The pieces the Admin page's tabs share: the panel, the scrolling list, the pager, the search box
  and the action button.

  ## Examples

      <.pager list="users" page={@users_page} total={@users_total} />
      <.action click="lock_user" id={user.id} ask="Lock this user?">Lock</.action>
      <.reason_form :if={@asking} asking={@asking} />
  """
  use Phoenix.Component

  alias ${ApiNameCamel}.Accounts.AdminLog
  alias ${ApiNameCamel}.Admin

  @doc "An atom as words: app admin for :app_admin."
  def words(atom), do: atom |> to_string() |> String.replace("_", " ")

  attr(:title, :string, default: nil)
  attr(:rest, :global)
  slot(:inner_block, required: true)

  @doc "A card with a title."
  def panel(assigns) do
    ~H"""
    <div class="card mb-4" {@rest}>
      <div class="card-body">
        <h5 :if={@title} class="card-title">{@title}</h5>
        {render_slot(@inner_block)}
      </div>
    </div>
    """
  end

  slot(:inner_block, required: true)

  @doc "A list about ten rows high that scrolls when it is longer."
  def scroll(assigns) do
    ~H"""
    <div style="max-height: 490px; overflow-y: auto">
      {render_slot(@inner_block)}
    </div>
    """
  end

  attr(:list, :string, required: true)
  attr(:page, :integer, required: true)
  attr(:total, :integer, required: true)

  @doc "Prev and Next for one list, with the rows shown."
  def pager(assigns) do
    assigns =
      assign(assigns,
        first: assigns.page * Admin.page_size() + 1,
        last: min((assigns.page + 1) * Admin.page_size(), assigns.total)
      )

    ~H"""
    <div :if={@total > 0} class="d-flex align-items-center">
      <button class="btn btn-outline-secondary btn-sm" disabled={@page == 0} phx-click="page" phx-value-list={@list} phx-value-to={@page - 1}>Prev</button>
      <span class="mx-2">{@first}–{@last} of {@total}</span>
      <button class="btn btn-outline-secondary btn-sm" disabled={@last >= @total} phx-click="page" phx-value-list={@list} phx-value-to={@page + 1}>Next</button>
    </div>
    """
  end

  attr(:id, :string, required: true)
  attr(:event, :string, required: true)
  attr(:value, :string, required: true)
  attr(:placeholder, :string, required: true)

  @doc "A search box that sends its text as it is typed."
  def search(assigns) do
    ~H"""
    <form id={@id} phx-submit={@event} phx-change={@event}>
      <input name="q" value={@value} placeholder={@placeholder} class="form-control" phx-debounce="300" />
    </form>
    """
  end

  attr(:click, :string, required: true)
  attr(:id, :string, default: nil)
  attr(:style, :string, default: "link")
  attr(:ask, :string, default: nil)
  attr(:optional, :boolean, default: false)
  attr(:rest, :global)
  slot(:inner_block, required: true)

  @doc "A button that sends an event about one row. Given what to ask, it asks for a reason first, which can be optional."
  def action(%{ask: nil} = assigns) do
    ~H"""
    <button class={"btn btn-sm btn-" <> @style} phx-click={@click} phx-value-id={@id} {@rest}>
      {render_slot(@inner_block)}
    </button>
    """
  end

  def action(assigns) do
    ~H"""
    <button class={"btn btn-sm btn-" <> @style} phx-click="ask" phx-value-event={@click} phx-value-ask={@ask} phx-value-optional={to_string(@optional)} phx-value-id={@id} {@rest}>
      {render_slot(@inner_block)}
    </button>
    """
  end

  defp reason_use("resend_confirmation"), do: "Kept in the admin log. The email holds only the link."

  defp reason_use(_event), do: "Everyone this affects is emailed the change and this reason."

  attr(:asking, :map, required: true)

  @doc "Asks why, for every change, and says who will read the reason."
  def reason_form(assigns) do
    ~H"""
    <div class="modal d-block" style="background: rgba(0, 0, 0, 0.5)" role="dialog" aria-modal="true" aria-labelledby="admin-reason-title">
      <div class="modal-dialog">
        <form id="admin-reason" class="modal-content" phx-submit="confirm_change">
          <div class="modal-body">
            <h5 id="admin-reason-title">{@asking.text}</h5>
            <label for="admin-reason-text">{if @asking.optional, do: "Reason (optional)", else: "Reason"}</label>
            <textarea id="admin-reason-text" name="reason" class="form-control" rows="3" maxlength={AdminLog.max_reason()} required={not @asking.optional} autofocus>{@asking.reason}</textarea>
            <small class="text-muted">{reason_use(@asking.event)}</small>
            <p :if={@asking.problem} class="text-danger mb-0">{@asking.problem}</p>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-outline-secondary btn-sm" phx-click="cancel_change">Cancel</button>
            <button class="btn btn-danger btn-sm">Confirm</button>
          </div>
        </form>
      </div>
    </div>
    """
  end
end
`;

/** Find a user, see what they hold and act on them */
const admin_users_tab = ({
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.Admin.UsersTab do
  @moduledoc """
  The Admin page's Users tab: find a user, see what they hold, change it, lock them out, reset
  their two-factor and manage their sessions, passkeys and linked providers.

  ## Examples

      <UsersTab.render users={@users} page={@users_page} total={@users_total} query={@user_query} selected={@selected} />
  """
  use Phoenix.Component

  import ${ApiNameCamel}.Admin.Components

  alias ${ApiNameCamel}.Admin

  attr(:users, :list, required: true)
  attr(:page, :integer, required: true)
  attr(:total, :integer, required: true)
  attr(:query, :string, required: true)
  attr(:selected, :map, default: nil)

  def render(assigns) do
    ~H"""
    <.panel title="Users">
      <.search id="admin-user-search" event="search_users" value={@query} placeholder="Search by email" />
      <table class="table table-hover mt-2">
        <tr :for={u <- @users} phx-click="select_user" phx-value-id={u.id} style="cursor: pointer">
          <td>{u.email}</td>
          <td>{if u.confirmed_at, do: "confirmed", else: "unconfirmed"}</td>
          <td class="text-danger">{if u.locked_at, do: "locked"}</td>
        </tr>
      </table>
      <.pager list="users" page={@page} total={@total} />
    </.panel>
    <.details :if={@selected} selected={@selected} />
    """
  end

  defp details(assigns) do
    ~H"""
    <.panel id="admin-user" title={@selected.user.email}>
      <p :if={@selected.user.locked_at} class="text-danger">Locked since {@selected.user.locked_at}</p>
      <.action :if={!@selected.user.locked_at} click="lock_user" id={@selected.user.id} style="danger" ask="Lock this user and sign them out everywhere?">
        Lock
      </.action>
      <.action :if={@selected.user.locked_at} click="unlock_user" id={@selected.user.id} ask="Unlock this user?" style="outline-primary">Unlock</.action>

      <.action :if={@selected.confirmation == :can_send} click="resend_confirmation" id={@selected.user.id} style="outline-primary" ask={"Send " <> @selected.user.email <> " a fresh confirmation email?"} optional>
        Resend confirmation
      </.action>

      <h6 class="mt-3">Accounts ({length(@selected.accounts)})</h6>
      <table class="table" id="admin-user-accounts">
        <tr :for={row <- @selected.accounts}>
          <td>{row.account.name}</td>
          <td>{row.role}</td>
          <td class="text-danger">{if row.account.disabled_at, do: "disabled"}</td>
        </tr>
      </table>

      <h6>App access</h6>
      <table class="table" id="admin-user-tags">
        <tr :for={tag <- @selected.app_tags}>
          <td>{tag.name}</td>
          <td class="text-muted">{tag.desc}</td>
          <td>
            <span :if={tag.held and not tag.direct}>held through a group</span>
            <.action :if={tag.direct} click="set_app_tag" id={@selected.user.id} style="outline-danger" phx-value-tag={tag.name} phx-value-on="false" ask={"Take " <> tag.name <> " from this user?"}>Remove</.action>
            <.action :if={not tag.held} click="set_app_tag" id={@selected.user.id} style="outline-primary" phx-value-tag={tag.name} phx-value-on="true" ask={"Give " <> tag.name <> " to this user?"}>Give</.action>
          </td>
        </tr>
      </table>

      <h6>Two-factor</h6>
      <p>2FA: {if @selected.two_factor.two_factor_enabled, do: "on", else: "off"} · methods: {Enum.join(@selected.two_factor.methods, ", ")}</p>
      <.action click="reset_two_factor" id={@selected.user.id} style="outline-danger" ask="Clear this user's two-factor methods and sign them out everywhere? Where two-factor is required they set it up again.">
        Reset 2FA
      </.action>

      <h6 class="mt-3">Sessions ({length(@selected.sessions)})</h6>
      <.action click="revoke_sessions" id={@selected.user.id} ask="Sign this user out everywhere?" style="danger">
        Sign out everywhere
      </.action>
      <p class="text-muted">
        Access tokens are not stored: each lasts up to {Admin.access_token_ttl()}s and none is issued after its session is signed out.
      </p>
      <.scroll>
        <table class="table">
          <tr :for={s <- @selected.sessions}>
            <td>{s.inserted_at}</td>
            <td>{s.account_scope}</td>
            <td>
              <.action click="revoke_session" id={@selected.user.id} ask="Sign out this session?" phx-value-family={s.family_id}>
                Sign out
              </.action>
            </td>
          </tr>
        </table>
      </.scroll>

      <h6>Passkeys ({length(@selected.passkeys)}) · recovery codes left: {@selected.recovery_codes}</h6>
      <.action click="reset_recovery_codes" id={@selected.user.id} style="outline-danger" ask="Invalidate this user's recovery codes? They will need to make a new set in settings.">
        Reset recovery codes
      </.action>
      <.scroll>
        <table class="table">
          <tr :for={k <- @selected.passkeys}>
            <td>{k.label}</td>
            <td>
              <.action click="remove_passkey" id={@selected.user.id} ask="Remove this passkey?" phx-value-key={k.id}>
                Remove
              </.action>
            </td>
          </tr>
        </table>
      </.scroll>

      <h6>Linked providers ({length(@selected.providers)})</h6>
      <.scroll>
        <table class="table">
          <tr :for={p <- @selected.providers}>
            <td>{p.provider}</td>
            <td>{p.provider_email}</td>
            <td>
              <.action click="unlink_provider" id={@selected.user.id} ask="Unlink this provider?" phx-value-token={p.id}>
                Unlink
              </.action>
            </td>
          </tr>
        </table>
      </.scroll>
    </.panel>
    """
  end
end
`;

/** Find an account, walk the tree, move or disable it and change who runs it */
const admin_accounts_tab = ({
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.Admin.AccountsTab do
  @moduledoc """
  The Admin page's Accounts tab: find an account, set its 2FA policy, walk the account tree, move
  or disable an account and change who runs it.

  ## Examples

      <AccountsTab.render accounts={@accounts} page={@accounts_page} total={@accounts_total} query={@account_query} selected={@account} parents={@parents} parent_query={@parent_query} />
  """
  use Phoenix.Component

  import ${ApiNameCamel}.Admin.Components

  attr(:accounts, :list, required: true)
  attr(:page, :integer, required: true)
  attr(:total, :integer, required: true)
  attr(:query, :string, required: true)
  attr(:selected, :map, default: nil)
  attr(:parents, :list, required: true)
  attr(:parent_query, :string, required: true)

  def render(assigns) do
    ~H"""
    <.panel title="Accounts">
      <.search id="admin-account-search" event="search_accounts" value={@query} placeholder="Search by account name" />
      <table class="table table-hover mt-2">
        <tr :for={a <- @accounts}>
          <td><.action click="select_account" id={a.id}>{a.name}</.action></td>
          <td class="text-danger">{if a.disabled_at, do: "disabled"}</td>
          <td>
            <.action click="toggle_policy" id={a.id} style="outline-primary" phx-value-field="require_2fa" phx-value-on={to_string(!a.require_2fa)} ask={if a.require_2fa, do: "Stop requiring two-factor here?", else: "Require two-factor in this account and beneath it?"}>
              Require 2FA: {if a.require_2fa, do: "on", else: "off"}
            </.action>
          </td>
          <td>
            <.action click="toggle_policy" id={a.id} style="outline-primary" phx-value-field="allow_email_codes" phx-value-on={to_string(!a.allow_email_codes)} ask={if a.allow_email_codes, do: "Block emailed codes in this account and beneath it?", else: "Allow emailed codes here?"}>
              Email codes: {if a.allow_email_codes, do: "allowed", else: "blocked"}
            </.action>
          </td>
        </tr>
      </table>
      <.pager list="accounts" page={@page} total={@total} />
    </.panel>
    <.details :if={@selected} selected={@selected} parents={@parents} parent_query={@parent_query} />
    """
  end

  defp details(assigns) do
    ~H"""
    <.panel id="admin-account">
      <p id="admin-account-above">
        <span :for={a <- @selected.above}><.action click="select_account" id={a.id}>{a.name}</.action> /</span>
        <strong>{@selected.account.name}</strong>
      </p>
      <p :if={@selected.account.disabled_at} class="text-danger">Disabled since {@selected.account.disabled_at}, with every account beneath it</p>
      <p :if={@selected.disabled and !@selected.account.disabled_at} class="text-danger">Disabled by an account above it</p>
      <.action :if={!@selected.account.disabled_at} click="disable_account" id={@selected.account.id} style="danger" ask="Disable this account and every account beneath it?">
        Disable
      </.action>
      <.action :if={@selected.account.disabled_at} click="enable_account" id={@selected.account.id} ask="Enable this account again?" style="outline-primary">Enable</.action>

      <h6 class="mt-3">Sub-accounts ({@selected.children_total})</h6>
      <table class="table" id="admin-account-children">
        <tr :for={c <- @selected.children}>
          <td><.action click="select_account" id={c.id}>{c.name}</.action></td>
          <td class="text-danger">{if c.disabled_at, do: "disabled"}</td>
        </tr>
      </table>
      <.pager list="children" page={@selected.children_page} total={@selected.children_total} />

      <h6 class="mt-3">Members ({length(@selected.members)})</h6>
      <.scroll>
        <table class="table" id="admin-account-members">
          <tr :for={m <- @selected.members}>
            <td>{m.email}</td>
            <td>{m.role}{if m.admin and m.role != "owner", do: ", admin"}</td>
            <td :if={m.inherited} class="text-muted">from {m.from_account_name}</td>
            <td :if={not m.inherited}><.member_actions :if={m.role != "owner" and not @selected.disabled} member={m} account={@selected.account} /></td>
          </tr>
        </table>
      </.scroll>

      <h6 class="mt-3">Move</h6>
      <.action :if={@selected.account.parent_account_id} click="move_account" id={@selected.account.id} style="outline-primary" ask="Make this account top-level?">Make top-level</.action>
      <.search id="admin-account-parents" event="search_parents" value={@parent_query} placeholder="Find the account to move it beneath" />
      <table class="table">
        <tr :for={p <- @parents}>
          <td>{p.name}</td>
          <td><.action click="move_account" id={@selected.account.id} phx-value-parent={p.id} ask={"Move this account beneath " <> p.name <> "?"}>Move here</.action></td>
        </tr>
      </table>
    </.panel>
    """
  end

  defp member_actions(assigns) do
    ~H"""
    <.action click="set_account_admin" id={@account.id} phx-value-user={@member.user_id} phx-value-on={to_string(!@member.admin)} ask={if @member.admin, do: "Remove " <> @member.email <> " as admin?", else: "Make " <> @member.email <> " an admin?"}>
      {if @member.admin, do: "Remove admin", else: "Make admin"}
    </.action>
    <.action click="transfer_account" id={@account.id} phx-value-user={@member.user_id} ask={"Make " <> @member.email <> " the owner?"}>
      Make owner
    </.action>
    """
  end
end
`;

/** Pending invitations, to resend or withdraw */
const admin_invitations_tab = ({
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.Admin.InvitationsTab do
  @moduledoc """
  The Admin page's Invitations tab: pending invitations, to resend or withdraw.

  ## Examples

      <InvitationsTab.render invitations={@invitations} page={@invitations_page} total={@invitations_total} />
  """
  use Phoenix.Component

  import ${ApiNameCamel}.Admin.Components

  attr(:invitations, :list, required: true)
  attr(:page, :integer, required: true)
  attr(:total, :integer, required: true)

  def render(assigns) do
    ~H"""
    <.panel title={"Pending invitations (#{@total})"}>
      <table class="table">
        <tr :for={i <- @invitations}>
          <td>{i.email}</td>
          <td>{i.inserted_at}</td>
          <td>
            <.action :if={i.email} click="resend_invitation" id={i.id} ask={"Send " <> i.email <> " a fresh invitation?"} optional={i.account_id == nil or i.note not in [nil, ""]}>Resend</.action>
            <.action click="withdraw_invitation" id={i.id} ask="Withdraw this invitation?" optional>Withdraw</.action>
          </td>
        </tr>
      </table>
      <.pager list="invitations" page={@page} total={@total} />
    </.panel>
    """
  end
end
`;

/** The password sign-in shown in dev to anyone who is not an admin */
const admin_sign_in = ({ ApiNameCamel }: ApiAppData) => `defmodule ${ApiNameCamel}.Admin.SignIn do
  @moduledoc """
  The password sign-in the Admin page shows in dev to anyone who is not an admin. It signs in
  through the JSON API, then reloads the page. Outside dev \`${ApiNameCamel}.Admin.Gate\` sends them away.

  ## Examples

      <SignIn.render />
  """
  use Phoenix.Component

  import ${ApiNameCamel}.Admin.Components

  @submit """
  event.preventDefault();
  const fields = Object.fromEntries(new FormData(this)), message = this.querySelector('.msg');
  fetch('/api/users/log_in', {
    method: 'POST',
    headers: {'content-type': 'application/json'},
    body: JSON.stringify(fields)
  }).then(response => response.json().then(body =>
    response.ok && !body.two_factor
      ? location.reload()
      : message.textContent = body.error || 'Sign-in needs another step or failed'
  ))
  """

  def render(assigns) do
    assigns = assign(assigns, submit: @submit)

    ~H"""
    <.panel id="admin-sign-in" title="Sign in as an admin" phx-update="ignore">
      <form onsubmit={@submit}>
        <input name="email" type="email" placeholder="Email" class="form-control mb-2" required />
        <input name="password" type="password" placeholder="Password" class="form-control mb-2" required />
        <button class="btn btn-primary btn-sm">Sign in</button>
        <p class="msg text-danger mt-2"></p>
      </form>
      <p class="text-muted">Signed in already? This tab needs the admin tag.</p>
    </.panel>
    """
  end
end
`;

/** Writes the Admin page's tabs and shared components */
const add_auth_admin_tabs = (appData: ApiAppData) => {
  const { AuthLibDir } = appData,
    AdminDir = join(AuthLibDir, "admin");

  return generateFiles(
    [
      [AdminDir, "components.ex", admin_components(appData)],
      [AdminDir, "users_tab.ex", admin_users_tab(appData)],
      [AdminDir, "accounts_tab.ex", admin_accounts_tab(appData)],
      [AdminDir, "invitations_tab.ex", admin_invitations_tab(appData)],
      [AdminDir, "sign_in.ex", admin_sign_in(appData)],
    ],
    "add_auth_admin_tabs",
  );
};

export { add_auth_admin_tabs };
