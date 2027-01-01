/**
 * Writes appeals: asking an admin to undo a removal, a lock or a disabled account, deciding on it, the Appeals tab and the endpoints of someone's own notices.
 *
 * @module generators/add_auth/add_auth_appeals
 * @example
 * ```ts
 * import { add_auth_appeals } from "@/generators/add_auth/add_auth_appeals";
 * await add_auth_appeals(apiAppData);
 * ```
 */
import { join } from "@/utils/path";
import { generateFiles } from "..";
import { ApiAppData } from "../add_api";
import { MAX_MESSAGE } from "./admin_log_limits";

const admin_appeal = ({
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.Accounts.AdminAppeal do
  @moduledoc """
  Ecto schema for a person's appeal against a log entry. It is open until an admin reinstates or
  declines it, or until it is closed because its account is gone. See \`${ApiNameCamel}.Accounts.Appeals\`.

  ## Examples

      %${ApiNameCamel}.Accounts.AdminAppeal{log_id: log.id, user_id: user.id}
      |> ${ApiNameCamel}.Accounts.AdminAppeal.changeset(%{message: "That was not me"})
  """
  use Ecto.Schema
  import Ecto.Changeset

  alias ${ApiNameCamel}.Accounts.{AdminLogEntry, PlainText, User}

  @max_message ${MAX_MESSAGE}

  @type t :: %__MODULE__{
          id: Ecto.UUID.t() | nil,
          log_id: Ecto.UUID.t() | nil,
          log: AdminLogEntry.t() | Ecto.Association.NotLoaded.t() | nil,
          account_id: Ecto.UUID.t() | nil,
          user_id: Ecto.UUID.t() | nil,
          user: User.t() | Ecto.Association.NotLoaded.t() | nil,
          message: String.t() | nil,
          status: :open | :reinstated | :declined | :closed,
          decided_by: Ecto.UUID.t() | nil,
          decision_reason: String.t() | nil,
          decided_at: DateTime.t() | nil,
          inserted_at: DateTime.t() | nil
        }

  @primary_key {:id, :binary_id, autogenerate: true}
  schema "admin_appeals" do
    belongs_to(:log, AdminLogEntry, type: :binary_id)
    field(:account_id, :binary_id)
    belongs_to(:user, User, type: :binary_id)
    field(:message, :string)
    field(:status, Ecto.Enum, values: [:open, :reinstated, :declined, :closed], default: :open)
    field(:decided_by, :binary_id)
    field(:decision_reason, :string)
    field(:decided_at, :utc_datetime_usec)

    timestamps(type: :utc_datetime_usec, updated_at: false)
  end

  @doc "The longest message an appeal takes."
  def max_message, do: @max_message

  @doc "Casts and validates what the person says. One appeal per person and entry can be open."
  def changeset(appeal, attrs) do
    appeal
    |> cast(attrs, [:message])
    |> update_change(:message, &PlainText.clean/1)
    |> validate_required([:message])
    |> validate_length(:message, max: @max_message)
    |> unique_constraint(:log_id, name: :one_open_admin_appeal, error_key: :open)
    |> unique_constraint(:log_id, name: :admin_appeals_log_id_user_id_index, error_key: :open)
  end
end
`;

const appeals = ({
  AppNameCamel,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.Accounts.Appeals do
  @moduledoc """
  Appeals against being locked, against a disabled account and against being removed from one. The
  person affected appeals while it lasts, one appeal at a time. An app admin decides, or for a removal
  an admin of that account too, never about their own appeal.

  Reinstating undoes the change through the same functions an admin would use, so it is logged and
  emailed like any other. An admin undoing the change directly settles the open appeals against it.

  ## Examples

      {:ok, appeal} = Appeals.open(user, notice_id, "That was not me")
      {:ok, _result} = Appeals.decide(appeal.id, :reinstate, by: admin, as: :app_admin, reason: "Agreed")
      Appeals.locked(user)
      # => %{reason: "Spam", locked_at: ~U[...], appeal: nil, token: "SFMyNTY..."}
  """
  import Ecto.Query

  alias ${ApiNameCamel}.Accounts
  alias ${ApiNameCamel}.Accounts.{Account, AdminAppeal, AdminLog, AdminLogEntry, Notices, User}
  alias ${ApiNameCamel}.Admin
  alias ${ApiNameCamel}.Admin.Locks

  alias ${AppNameCamel}.AuthRepo, as: Repo

  @appealable ~w(user_locked account_disabled member_removed)
  @token_salt "locked user appeal"
  @token_seconds 30 * 60

  @doc "Whether this kind of change can be appealed."
  def appealable?(%AdminLogEntry{action: action}), do: action in @appealable

  @doc "Appeals the change a notice of the user's is about, while it still stands."
  def open(%User{} = user, notice_id, message) do
    case Notices.get(user, notice_id) do
      nil -> {:error, :not_found}
      %{log: log} -> open_against(log, user, message)
    end
  end

  @doc "Appeals a lock with the token a refused sign-in answered. It opens no session."
  def open_locked(token, message) do
    with {:ok, log, user} <- lock_of(token), do: open_against(log, user, message)
  end

  @doc "What the refused sign-in told about the lock, for its token, while the lock still stands."
  def locked_by(token) do
    with {:ok, log, user} <- lock_of(token),
         true <- in_force?(log) || {:error, :outdated},
         do: {:ok, user |> locked() |> Map.put(:token, token)}
  end

  defp lock_of(token) do
    with {:ok, log_id} <- verify(token),
         %AdminLogEntry{action: "user_locked"} = log <- Repo.get(AdminLogEntry, log_id),
         %User{} = user <- Accounts.find_user(log.target_id) do
      {:ok, log, user}
    else
      _invalid -> {:error, :invalid_token}
    end
  end

  defp verify(token) when is_binary(token),
    do: Phoenix.Token.verify(${ApiNameCamel}.Endpoint, @token_salt, token, max_age: @token_seconds)

  defp verify(_token), do: :error

  defp open_against(log, user, message) do
    Repo.transaction(fn ->
      hold(log)

      with true <- in_force?(log) || {:error, :outdated},
           {:ok, appeal} <- insert(log, user, message) do
        appeal
      else
        {:error, reason} -> Repo.rollback(reason)
      end
    end)
  end

  defp hold(%AdminLogEntry{account_id: nil, target_id: id}), do: Accounts.hold_user(id)
  defp hold(%AdminLogEntry{account_id: id}), do: Accounts.hold_roots([id])

  defp insert(log, user, message) do
    %AdminAppeal{log_id: log.id, account_id: log.account_id, user_id: user.id}
    |> AdminAppeal.changeset(%{message: message})
    |> Repo.insert()
    |> case do
      {:error, %{errors: [{:open, _taken} | _]}} -> {:error, :already_appealed}
      result -> result
    end
  end

  @doc "Whether the change still stands, and no later one took its place."
  def in_force?(%AdminLogEntry{action: action} = log),
    do: appealable?(log) and stands?(action, log) and latest?(log)

  defp stands?("user_locked", %{target_id: id}),
    do: Repo.exists?(from(u in User, where: u.id == ^id and not is_nil(u.locked_at)))

  defp stands?("account_disabled", %{account_id: id}),
    do: Repo.exists?(from(a in Account, where: a.id == ^id and not is_nil(a.disabled_at)))

  defp stands?("member_removed", %{account_id: id, target_id: user_id}),
    do: Accounts.account_exists?(id) and not Accounts.direct_member?(id, %User{id: user_id})

  defp latest?(%AdminLogEntry{inserted_at: at} = log),
    do: log |> same_change() |> where([l], l.inserted_at > ^at) |> Repo.exists?() |> Kernel.not()

  defp same_change(%{action: "user_locked", target_id: id}),
    do: from(l in AdminLogEntry, where: l.action == "user_locked" and l.target_id == ^id)

  defp same_change(%{action: "account_disabled", account_id: id}),
    do: from(l in AdminLogEntry, where: l.action == "account_disabled" and l.account_id == ^id)

  defp same_change(%{action: "member_removed", account_id: id, target_id: user_id}),
    do:
      from(l in AdminLogEntry,
        where: l.action == "member_removed" and l.account_id == ^id and l.target_id == ^user_id
      )

  @doc "The user's latest appeal against the entry, or nil."
  def latest(%AdminLogEntry{id: log_id}, user_id) do
    from(a in AdminAppeal,
      where: a.log_id == ^log_id and a.user_id == ^user_id,
      order_by: [desc: a.inserted_at, desc: a.id],
      limit: 1
    )
    |> Repo.one()
  end

  @doc """
  What a locked user is told when their sign-in is refused: why, since when, their latest appeal and
  a token that can only appeal this lock, for half an hour.
  """
  def locked(%User{id: id, locked_at: at}) do
    log =
      %{action: "user_locked", target_id: id}
      |> same_change()
      |> order_by(desc: :inserted_at)
      |> limit(1)
      |> Repo.one()

    %{
      reason: log && log.reason,
      locked_at: at,
      appeal: log && latest(log, id),
      token: log && Phoenix.Token.sign(${ApiNameCamel}.Endpoint, @token_salt, log.id)
    }
  end

  @doc "One page of every appeal, open ones first, then newest first: {rows, total}."
  def page(page \\\\ 0), do: open_first(AdminAppeal, page)

  @doc "One page of the appeals against removals from the account: {rows, total}."
  def account_page(account_id, page \\\\ 0) do
    from(a in AdminAppeal,
      join: l in assoc(a, :log),
      where: a.account_id == ^account_id and l.action == "member_removed"
    )
    |> open_first(page)
  end

  defp open_first(query, page) do
    {rows, total} =
      query
      |> order_by([a], asc: fragment("CASE WHEN ? = 'open' THEN 0 ELSE 1 END", a.status))
      |> order_by([a], desc: a.inserted_at, desc: a.id)
      |> Admin.paged(page)

    {Repo.preload(rows, [:log, :user]), total}
  end

  @doc "The appeal with its log entry, or nil."
  def get(id) do
    with {:ok, id} <- Ecto.UUID.cast(id),
         %AdminAppeal{} = appeal <- Repo.get(AdminAppeal, id) do
      Repo.preload(appeal, [:log, :user])
    else
      _missing -> nil
    end
  end

  @doc """
  Decides an open appeal: \`:reinstate\` undoes the change, \`:decline\` leaves it. Takes the options of
  \`${ApiNameCamel}.Accounts.AdminLog.record/3\`; both need a reason.
  """
  def decide(id, decision, opts) do
    with %AdminAppeal{} = appeal <- get(id) || {:error, :not_found},
         :ok <- not_own(appeal, opts[:by]),
         :ok <- still_open(appeal),
         do: decided(decision, appeal, Keyword.put(opts, :reason_needed, :always))
  end

  defp not_own(%{user_id: id}, %User{id: id}), do: {:error, :own_appeal}
  defp not_own(_appeal, _admin), do: :ok

  defp still_open(%{status: :open}), do: :ok
  defp still_open(_decided), do: {:error, :already_decided}

  defp decided(:decline, %{log: log} = appeal, opts) do
    opts
    |> Keyword.merge(
      appeal: {appeal, :declined},
      target: %User{id: appeal.user_id},
      account: log.account_id && %Account{id: log.account_id}
    )
    |> then(&AdminLog.record(:appeal_declined, &1, fn _rows -> {:ok, appeal, %{"appealed" => log.action}} end))
  end

  defp decided(:reinstate, %{log: log} = appeal, opts),
    do: undo(log.action, log, Keyword.put(opts, :appeal, {appeal, :reinstated}))

  defp undo("user_locked", log, opts), do: Locks.unlock_user(log.target_id, opts)

  defp undo("account_disabled", log, opts),
    do: Locks.set_account_disabled(log.account_id, false, opts)

  defp undo("member_removed", log, opts),
    do:
      Accounts.reinstate_member(
        %Account{id: log.account_id},
        %User{id: log.target_id},
        log.details,
        opts
      )

  @doc "Settles the appeal a change decides, unless someone else just did. For \`${ApiNameCamel}.Accounts.AdminLog\`."
  def claim(nil, _opts), do: :ok

  def claim({%AdminAppeal{id: id}, status}, opts) do
    case close(from(a in AdminAppeal, where: a.id == ^id), status, opts[:by], opts[:reason]) do
      1 -> :ok
      0 -> {:error, :already_decided}
    end
  end

  @doc """
  Settles the open appeals a new log entry leaves nothing to decide for: the change was undone, or
  its account is gone.
  """
  def settle(%AdminLogEntry{action: "user_unlocked"} = log),
    do: settle(log, %{action: "user_locked", target_id: log.target_id}, :reinstated)

  def settle(%AdminLogEntry{action: "account_enabled"} = log),
    do: settle(log, %{action: "account_disabled", account_id: log.account_id}, :reinstated)

  def settle(%AdminLogEntry{action: "member_added"} = log),
    do: settle(log, %{log | action: "member_removed"}, :reinstated)

  def settle(%AdminLogEntry{action: "account_deleted", account_id: id} = log),
    do:
      close(
        from(a in AdminAppeal, where: a.account_id == ^id),
        :closed,
        %{id: log.actor_id},
        log.reason
      )

  def settle(_other), do: 0

  defp settle(log, undone, status) do
    against = undone |> same_change() |> select([l], l.id)

    close(
      from(a in AdminAppeal, where: a.log_id in subquery(against)),
      status,
      %{id: log.actor_id},
      log.reason
    )
  end

  defp close(appeals, status, by, reason) do
    {count, _} =
      appeals
      |> where([a], a.status == :open)
      |> Repo.update_all(
        set: [
          status: status,
          decided_by: by.id,
          decision_reason: reason,
          decided_at: DateTime.utc_now()
        ]
      )

    count
  end
end
`;

const appeals_tab = ({ ApiNameCamel }: ApiAppData) => `defmodule ${ApiNameCamel}.Admin.AppealsTab do
  @moduledoc """
  The Admin page's Appeals tab: what people say about being locked, disabled or removed, to reinstate
  or decline. Open appeals come first.

  ## Examples

      <AppealsTab.render appeals={@appeals} page={@appeals_page} total={@appeals_total} />
  """
  use Phoenix.Component

  import ${ApiNameCamel}.Admin.Components

  alias ${ApiNameCamel}.Accounts.ChangeText

  attr(:appeals, :list, required: true)
  attr(:page, :integer, required: true)
  attr(:total, :integer, required: true)

  def render(assigns) do
    ~H"""
    <.panel title={"Appeals (#{@total})"}>
      <table class="table" id="admin-appeals">
        <tr :for={a <- @appeals}>
          <td>{a.inserted_at}</td>
          <td>
            <div>{ChangeText.sentence(a.log)}</div>
            <div class="text-muted">Reason: {a.log.reason}</div>
          </td>
          <td>
            <div>{a.user && a.user.email}</div>
            <div style="white-space: pre-wrap">{a.message}</div>
          </td>
          <td>
            {a.status}
            <div :if={a.decision_reason} class="text-muted">{a.decision_reason}</div>
          </td>
          <td>
            <.action :if={a.status == :open} click="reinstate_appeal" id={a.id} style="outline-primary" ask="Reinstate? This undoes the change.">Reinstate</.action>
            <.action :if={a.status == :open} click="decline_appeal" id={a.id} style="outline-danger" ask="Decline this appeal?">Decline</.action>
          </td>
        </tr>
      </table>
      <.pager list="appeals" page={@page} total={@total} />
    </.panel>
    """
  end
end
`;

const notice_json_controller = ({
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.NoticeJSONController do
  @moduledoc """
  What admins changed for the signed-in user, and their appeals. Someone locked cannot sign in, so
  they appeal with the token their refused sign-in answered.

  ## Examples

      get("/users/notices", NoticeJSONController, :index)
      post("/users/notices/:id/appeal", NoticeJSONController, :appeal)
      put("/users/notices/:id/dismiss", NoticeJSONController, :dismiss)
      post("/users/locked", NoticeJSONController, :show_lock)
      post("/users/locked/appeal", NoticeJSONController, :appeal_lock)

  The bodies are built inline and declared in __openapi__/0 for mix swagger.update.
  """
  use ${ApiNameCamel}, :controller
  use ImmSpecNSwag.DeclareAuth

  import ${ApiNameCamel}.AccountErrors, only: [fail: 2]

  alias ${ApiNameCamel}.Accounts.{AdminAppeal, Appeals, Notices}
  alias ${ApiNameCamel}.{ApiSchemas, PageParam, ResponseBodies}

  action_fallback(${ApiNameCamel}.FallbackController)

  @doc false
  def __openapi__ do
    message = %{type: "string", minLength: 1, maxLength: AdminAppeal.max_message()}
    appealed = ApiSchemas.refusals(%{201 => ApiSchemas.data(ApiSchemas.appeal())}, [409, 422])

    %{
      index: %{responses: %{200 => ApiSchemas.page(ApiSchemas.notice())}},
      appeal: %{
        request: ApiSchemas.body(~w(message), %{message: message}),
        responses: ApiSchemas.refusals(appealed, [404])
      },
      dismiss: %{
        responses: ApiSchemas.refusals(%{200 => ApiSchemas.status("dismissed")}, [404, 409])
      },
      show_lock: %{
        request: ApiSchemas.body(~w(token), %{token: %{type: "string"}}),
        responses: ApiSchemas.refusals(%{200 => ApiSchemas.data(ApiSchemas.lock())}, [409, 422])
      },
      appeal_lock: %{
        request: ApiSchemas.body(~w(token message), %{token: %{type: "string"}, message: message}),
        responses: appealed
      }
    }
  end

  @doc "GET /api/users/notices: what admins changed for you, newest first. Takes page, from 0."
  @auth :user
  def index(%{assigns: %{current_user: user}} = conn, params) do
    {notices, total} = Notices.page(user, PageParam.page(params))
    json(conn, notices |> Enum.map(&show/1) |> ResponseBodies.page(total))
  end

  defp show(%{log: log} = notice),
    do:
      ResponseBodies.notice(
        notice,
        Appeals.in_force?(log),
        Appeals.latest(log, notice.user_id)
      )

  @doc "POST /api/users/notices/:id/appeal: appeals a lock, a disabled account or a removal while it lasts."
  @auth :user
  def appeal(%{assigns: %{current_user: user}} = conn, %{"id" => id} = params),
    do: user |> Appeals.open(id, params["message"]) |> appealed(conn)

  @doc "PUT /api/users/notices/:id/dismiss: hides the notice of a removal."
  @auth :user
  def dismiss(%{assigns: %{current_user: user}} = conn, %{"id" => id}) do
    case Notices.dismiss(user, id) do
      {:ok, _notice} -> json(conn, ResponseBodies.status("dismissed"))
      error -> fail(conn, error)
    end
  end

  @doc "POST /api/users/locked: why the login is locked, for the token a provider's sign-in came back with."
  @auth :public
  def show_lock(conn, params) do
    case Appeals.locked_by(params["token"]) do
      {:ok, locked} -> json(conn, locked |> ResponseBodies.lock() |> ResponseBodies.data())
      error -> fail(conn, error)
    end
  end

  @doc "POST /api/users/locked/appeal: appeals a lock with the token from the refused sign-in."
  @auth :public
  def appeal_lock(conn, params),
    do: params["token"] |> Appeals.open_locked(params["message"]) |> appealed(conn)

  defp appealed({:ok, appeal}, conn),
    do:
      conn
      |> put_status(:created)
      |> json(appeal |> ResponseBodies.appeal() |> ResponseBodies.data())

  defp appealed(error, conn), do: fail(conn, error)
end
`;

/** Writes appeals, the Appeals tab and the notices endpoints */
const add_auth_appeals = (appData: ApiAppData) => {
  const { AuthLibDir } = appData;

  return generateFiles(
    [
      [join(AuthLibDir, "accounts"), "admin_appeal.ex", admin_appeal(appData)],
      [join(AuthLibDir, "accounts"), "appeals.ex", appeals(appData)],
      [join(AuthLibDir, "admin"), "appeals_tab.ex", appeals_tab(appData)],
      [
        join(AuthLibDir, "controllers"),
        "notice_json_controller.ex",
        notice_json_controller(appData),
      ],
    ],
    "add_auth_appeals",
  );
};

export { add_auth_appeals };
