/**
 * Writes what the Admin page shows: the users, accounts and invitations tabs, the pieces they share and
 * their styles in the project's theme.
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

/** The pager, search box and action button the tabs share */
const admin_components = ({
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.Admin.Components do
  @moduledoc """
  The pieces the Admin page's tabs share: the pager, the search box and the action button.

  ## Examples

      <.pager list="users" page={@users_page} total={@users_total} />
      <.action click="lock_user" id={user.id} confirm="Lock this user?">Lock</.action>
  """
  use Phoenix.Component

  alias ${ApiNameCamel}.Admin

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
  attr(:confirm, :string, default: nil)
  attr(:rest, :global)
  slot(:inner_block, required: true)

  @doc "A button that sends an event about one row, asking first when given a confirm text."
  def action(assigns) do
    ~H"""
    <button class={"btn btn-sm btn-" <> @style} phx-click={@click} phx-value-id={@id} data-confirm={@confirm} {@rest}>
      {render_slot(@inner_block)}
    </button>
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
    <div class="card mb-4">
      <div class="card-body">
        <h5 class="card-title">Users</h5>
        <.search id="admin-user-search" event="search_users" value={@query} placeholder="Search by email" />
        <table class="table table-hover mt-2">
          <tr :for={u <- @users} phx-click="select_user" phx-value-id={u.id} class="imm-row">
            <td>{u.email}</td>
            <td>{if u.confirmed_at, do: "confirmed", else: "unconfirmed"}</td>
            <td class="imm-off">{if u.locked_at, do: "locked"}</td>
          </tr>
        </table>
        <.pager list="users" page={@page} total={@total} />
      </div>
    </div>
    <.details :if={@selected} selected={@selected} />
    """
  end

  defp details(assigns) do
    ~H"""
    <div class="card mb-4" id="admin-user">
      <div class="card-body">
        <h5 class="card-title">{@selected.user.email}</h5>
        <p :if={@selected.user.locked_at} class="imm-off">Locked since {@selected.user.locked_at}</p>
        <.action :if={!@selected.user.locked_at} click="lock_user" id={@selected.user.id} style="danger" confirm="Lock this user and sign them out everywhere?">
          Lock
        </.action>
        <.action :if={@selected.user.locked_at} click="unlock_user" id={@selected.user.id} style="outline-primary">Unlock</.action>

        <h6 class="mt-3">Accounts ({length(@selected.accounts)})</h6>
        <table class="table" id="admin-user-accounts">
          <tr :for={row <- @selected.accounts}>
            <td>{row.account.name}</td>
            <td>{row.role}</td>
            <td class="imm-off">{if row.account.disabled_at, do: "disabled"}</td>
          </tr>
        </table>

        <h6>App access</h6>
        <table class="table" id="admin-user-tags">
          <tr :for={tag <- @selected.app_tags}>
            <td>{tag.name}</td>
            <td class="text-muted">{tag.desc}</td>
            <td>
              <span :if={tag.held and not tag.direct}>held through a group</span>
              <.action :if={tag.direct} click="set_app_tag" id={@selected.user.id} style="outline-danger" phx-value-tag={tag.name} phx-value-on="false">Remove</.action>
              <.action :if={not tag.held} click="set_app_tag" id={@selected.user.id} style="outline-primary" phx-value-tag={tag.name} phx-value-on="true">Give</.action>
            </td>
          </tr>
        </table>

        <h6>Two-factor</h6>
        <p>2FA: {if @selected.two_factor.two_factor_enabled, do: "on", else: "off"} · methods: {Enum.join(@selected.two_factor.methods, ", ")}</p>
        <.action click="reset_two_factor" id={@selected.user.id} style="outline-danger" confirm="Clear this user's two-factor methods and sign them out everywhere? Where two-factor is required they set it up again.">
          Reset 2FA
        </.action>

        <h6 class="mt-3">Sessions ({length(@selected.sessions)})</h6>
        <button class="btn btn-danger btn-sm" phx-click="revoke_sessions" phx-value-id={@selected.user.id}>
          Sign out everywhere
        </button>
        <p class="text-muted">
          Access tokens are not stored: each lasts up to {Admin.access_token_ttl()}s and none is issued after its session is signed out.
        </p>
        <div class="imm-scroll">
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
        <div class="imm-scroll">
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
        <div class="imm-scroll">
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
    <div class="card mb-4">
      <div class="card-body">
        <h5 class="card-title">Accounts</h5>
        <.search id="admin-account-search" event="search_accounts" value={@query} placeholder="Search by account name" />
        <table class="table table-hover mt-2">
          <tr :for={a <- @accounts}>
            <td><.action click="select_account" id={a.id}>{a.name}</.action></td>
            <td class="imm-off">{if a.disabled_at, do: "disabled"}</td>
            <td>
              <.action click="toggle_policy" id={a.id} style="outline-primary" phx-value-field="require_2fa" phx-value-on={to_string(!a.require_2fa)}>
                Require 2FA: {if a.require_2fa, do: "on", else: "off"}
              </.action>
            </td>
            <td>
              <.action click="toggle_policy" id={a.id} style="outline-primary" phx-value-field="allow_email_codes" phx-value-on={to_string(!a.allow_email_codes)}>
                Email codes: {if a.allow_email_codes, do: "allowed", else: "blocked"}
              </.action>
            </td>
          </tr>
        </table>
        <.pager list="accounts" page={@page} total={@total} />
      </div>
    </div>
    <.details :if={@selected} selected={@selected} parents={@parents} parent_query={@parent_query} />
    """
  end

  defp details(assigns) do
    ~H"""
    <div class="card mb-4" id="admin-account">
      <div class="card-body">
        <p id="admin-account-above">
          <span :for={a <- @selected.above}><.action click="select_account" id={a.id}>{a.name}</.action> /</span>
          <strong>{@selected.account.name}</strong>
        </p>
        <p :if={@selected.account.disabled_at} class="imm-off">Disabled since {@selected.account.disabled_at}, with every account beneath it</p>
        <p :if={@selected.disabled and !@selected.account.disabled_at} class="imm-off">Disabled by an account above it</p>
        <.action :if={!@selected.account.disabled_at} click="disable_account" id={@selected.account.id} style="danger" confirm="Disable this account and every account beneath it?">
          Disable
        </.action>
        <.action :if={@selected.account.disabled_at} click="enable_account" id={@selected.account.id} style="outline-primary">Enable</.action>

        <h6 class="mt-3">Sub-accounts ({@selected.children_total})</h6>
        <table class="table" id="admin-account-children">
          <tr :for={c <- @selected.children}>
            <td><.action click="select_account" id={c.id}>{c.name}</.action></td>
            <td class="imm-off">{if c.disabled_at, do: "disabled"}</td>
          </tr>
        </table>
        <.pager list="children" page={@selected.children_page} total={@selected.children_total} />

        <h6 class="mt-3">Members ({length(@selected.members)})</h6>
        <div class="imm-scroll">
          <table class="table" id="admin-account-members">
            <tr :for={m <- @selected.members}>
              <td>{m.email}</td>
              <td>{m.role}{if m.admin and m.role != "owner", do: ", admin"}</td>
              <td :if={m.inherited} class="text-muted">from {m.from_account_name}</td>
              <td :if={not m.inherited}><.member_actions :if={m.role != "owner" and not @selected.disabled} member={m} account={@selected.account} /></td>
            </tr>
          </table>
        </div>

        <h6 class="mt-3">Move</h6>
        <.action :if={@selected.account.parent_account_id} click="move_account" id={@selected.account.id} style="outline-primary">Make top-level</.action>
        <.search id="admin-account-parents" event="search_parents" value={@parent_query} placeholder="Find the account to move it beneath" />
        <table class="table">
          <tr :for={p <- @parents}>
            <td>{p.name}</td>
            <td><.action click="move_account" id={@selected.account.id} phx-value-parent={p.id} confirm={"Move this account beneath " <> p.name <> "?"}>Move here</.action></td>
          </tr>
        </table>
      </div>
    </div>
    """
  end

  defp member_actions(assigns) do
    ~H"""
    <.action click="set_account_admin" id={@account.id} phx-value-user={@member.user_id} phx-value-on={to_string(!@member.admin)}>
      {if @member.admin, do: "Remove admin", else: "Make admin"}
    </.action>
    <.action click="transfer_account" id={@account.id} phx-value-user={@member.user_id} confirm={"Make " <> @member.email <> " the owner?"}>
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
    <div class="card mb-4">
      <div class="card-body">
        <h5 class="card-title">Pending invitations ({@total})</h5>
        <table class="table">
          <tr :for={i <- @invitations}>
            <td>{i.email}</td>
            <td>{i.inserted_at}</td>
            <td>
              <.action :if={i.email} click="resend_invitation" id={i.id}>Resend</.action>
              <.action click="withdraw_invitation" id={i.id}>Withdraw</.action>
            </td>
          </tr>
        </table>
        <.pager list="invitations" page={@page} total={@total} />
      </div>
    </div>
    """
  end
end
`;

/** The shared theme's tokens and the page's rules, scoped to the Admin page */
const admin_theme = ({
  AppNameSnake,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.Admin.Theme do
  @moduledoc """
  The Admin page's styles in the app's theme: the colors, fonts and corners of the theme that
  \`THEME\` names in config/config.exs, read from the shared theme folder when this compiles.

  ## Examples

      ${ApiNameCamel}.Admin.Theme.css()
  """
  @theme Application.compile_env(:${AppNameSnake}, [:ui, :THEME], "default")
  @dir Path.expand("../../../../${AppNameSnake}/lib/typescript/theme", __DIR__)
  @files Enum.map(["base.css", "#{@theme}.css"], &Path.join(@dir, &1))

  for file <- @files, do: @external_resource(file)

  @tokens @files
          |> Enum.filter(&File.exists?/1)
          |> Enum.map_join("\\n", &File.read!/1)
          |> String.replace(~r/@import[^;]+;/, "")
          |> String.replace(":root", ".imm-admin")

  @styles """
  .imm-admin { background: var(--imm-ink, #fff); color: var(--imm-text, #212529); font-family: var(--imm-font-body, inherit); border-radius: var(--imm-radius, 8px); padding: 1.25rem; }
  .imm-admin h5, .imm-admin h6 { font-family: var(--imm-font-display, inherit); color: var(--imm-text-strong, inherit); }
  .imm-admin .card { background: var(--imm-surface, #fff); color: inherit; border: var(--imm-line-width, 1px) var(--imm-border-style, solid) var(--imm-line, #dee2e6); border-radius: var(--imm-radius, 8px); }
  .imm-admin .table, .imm-admin .table td, .imm-admin .table-hover tbody tr:hover { color: inherit; border-color: var(--imm-line, #dee2e6); }
  .imm-admin .table-hover tr:hover { background: var(--imm-surface-sunken, #f8f9fa); }
  .imm-admin .form-control { background: var(--imm-surface-sunken, #fff); color: inherit; border-color: var(--imm-line-strong, #ced4da); border-radius: var(--imm-radius-sm, 4px); }
  .imm-admin .form-control::placeholder, .imm-admin .text-muted { color: var(--imm-muted, #6c757d) !important; }
  .imm-admin .btn { border-radius: var(--imm-radius-sm, 4px); }
  .imm-admin .btn-link, .imm-admin .nav-link { color: var(--imm-cyan, #0d6efd); }
  .imm-admin .btn-primary, .imm-admin .nav-link.active { background: var(--imm-cyan, #0d6efd); border-color: var(--imm-cyan, #0d6efd); color: var(--imm-on-accent, #fff); }
  .imm-admin .btn-outline-primary, .imm-admin .btn-outline-secondary { border-color: var(--imm-line-strong, #6c757d); color: inherit; }
  .imm-admin .btn-danger { background: var(--imm-danger, #dc3545); border-color: var(--imm-danger, #dc3545); color: var(--imm-on-accent, #fff); }
  .imm-admin .btn-outline-danger { border-color: var(--imm-danger, #dc3545); color: var(--imm-danger, #dc3545); }
  .imm-admin .imm-off, .imm-admin .table td.imm-off { color: var(--imm-danger, #dc3545); }
  .imm-admin .alert-info { background: var(--imm-surface-sunken, #cff4fc); color: inherit; border-color: var(--imm-line-strong, #9eeaf9); }
  .imm-admin .imm-scroll { max-height: 490px; overflow-y: auto; }
  .imm-admin .imm-row { cursor: pointer; }
  """

  @doc "The theme's tokens and the page's rules, all scoped to .imm-admin."
  def css, do: @tokens <> @styles
end
`;

/** Writes the Admin page's tabs, shared components and theme */
const add_auth_admin_tabs = (appData: ApiAppData) => {
  const { AuthLibDir } = appData,
    AdminDir = join(AuthLibDir, "admin");

  return generateFiles(
    [
      [AdminDir, "components.ex", admin_components(appData)],
      [AdminDir, "users_tab.ex", admin_users_tab(appData)],
      [AdminDir, "accounts_tab.ex", admin_accounts_tab(appData)],
      [AdminDir, "invitations_tab.ex", admin_invitations_tab(appData)],
      [AdminDir, "theme.ex", admin_theme(appData)],
    ],
    "add_auth_admin_tabs",
  );
};

export { add_auth_admin_tabs };
