/**
 * Writes the log of what admins change for other people: the one function every such change goes through, the notices it saves, the mailer that sends them, the Logs tab and the log's endpoint.
 *
 * @module generators/add_auth/add_auth_admin_log
 * @example
 * ```ts
 * import { add_auth_admin_log } from "@/generators/add_auth/add_auth_admin_log";
 * await add_auth_admin_log(apiAppData);
 * ```
 */
import { join } from "@/utils/path";
import { generateFiles } from "..";
import { ApiAppData } from "../add_api";
import { MAX_REASON } from "./admin_log_limits";

const admin_log = ({
  AppNameCamel,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.Accounts.AdminLog do
  @moduledoc """
  The one way an admin changes someone else's login or an account. \`record/3\` makes the change, logs
  it and saves a notice for everyone it affects in one transaction, so none happens without the
  others. The people affected are emailed once it is done (\`${ApiNameCamel}.Accounts.NoticeMailer\`).

  A reason is required as soon as the change affects anyone but the person making it.

  This module only adds and reads entries, and the database refuses changing or deleting one.

  ## Examples

      AdminLog.record(:account_renamed, [by: admin, reason: "New brand", account: account], fn %{account: account} ->
        with {:ok, renamed} <- rename(account), do: {:ok, renamed, %{from: account.name, to: renamed.name}}
      end)

  ## Options

    * \`:by\` - the \`%User{}\` making the change (required)
    * \`:reason\` - why, up to ${MAX_REASON} characters
    * \`:as\` - the role they act in, when it is not the one they have in the account: \`:app_admin\`
    * \`:account\`, \`:target\` - the \`%Account{}\` and \`%User{}\` changed. Both are read again and held, so
      the change sees what is stored now
    * \`:hold\` - more account ids to hold
    * \`:affected\` - a function of the rows that returns the ids of the people affected, instead of the target
    * \`:target_email\` - who it is about when they have no user yet
    * \`:reason_needed\` - \`:always\` or \`:never\`, instead of when someone is affected
    * \`:appeal\` - an appeal this change decides, as \`{appeal, status}\`
    * \`:after\` - a function of the result to run once it is committed

  The change gets the rows and answers \`{:ok, result}\`, \`{:ok, result, details}\`, an error, or
  \`{:unchanged, result}\` when there was nothing to do, which logs nothing.
  """
  import Ecto.Query

  alias ${ApiNameCamel}.{Accounts, Admin}

  alias ${ApiNameCamel}.Accounts.{
    Account,
    AccountMember,
    AdminLogEntry,
    AdminNotice,
    Appeals,
    NoticeMailer,
    Offers,
    PlainText,
    User
  }

  alias ${AppNameCamel}.AuthRepo, as: Repo

  @max_reason ${MAX_REASON}
  @notices_at_once 500

  @type rows :: %{account: Account.t() | nil, target: User.t() | nil}
  @type change ::
          {:ok, term()} | {:ok, term(), map()} | {:unchanged, term()} | {:error, term()}

  @doc "The longest reason a change takes."
  def max_reason, do: @max_reason

  @doc "Makes a change and logs it, or does neither. See the module's options."
  @spec record(atom(), keyword(), (rows() -> change())) :: {:ok, term()} | {:error, term()}
  def record(action, opts, change) do
    case Repo.transaction(fn -> action |> logged(opts, change) |> committed() end) do
      {:ok, {:changed, result}} -> finished(result, opts[:after])
      {:ok, {:unchanged, result}} -> {:ok, result}
      {:error, reason} -> {:error, reason}
    end
  end

  defp committed({:error, reason}), do: Repo.rollback(reason)
  defp committed(done), do: done

  defp finished(result, nil), do: finished(result, & &1)

  defp finished(result, run) do
    run.(result)
    NoticeMailer.wake()
    {:ok, result}
  end

  defp logged(action, opts, change) do
    with {:ok, rows} <- hold(opts),
         people = affected(rows, opts),
         {:ok, reason} <- reason(opts[:reason], needed?(opts[:reason_needed], people)),
         opts = Keyword.merge(opts, Map.to_list(rows) ++ [reason: reason, people: people]),
         opts = Keyword.put_new_lazy(opts, :as, fn -> role(opts[:by], rows.account) end),
         :ok <- Appeals.claim(opts[:appeal], opts) do
      rows |> change.() |> keep(action, opts)
    end
  end

  defp keep({:ok, result}, action, opts), do: keep({:ok, result, %{}}, action, opts)

  defp keep({:ok, result, details}, action, opts) do
    {:ok, _entry} = insert(action, Keyword.put(opts, :details, details))
    {:changed, result}
  end

  defp keep({:unchanged, result}, _action, opts),
    do: if(opts[:appeal], do: {:error, :already_decided}, else: {:unchanged, result})

  defp keep({:error, _reason} = error, _action, _opts), do: error

  defp hold(opts) do
    [account, target] = [opts[:account], opts[:target]]
    Accounts.hold_roots(List.wrap(account && account.id) ++ List.wrap(opts[:hold]))
    if target, do: Accounts.hold_user(target.id)

    with {:ok, account} <- again(Account, account),
         {:ok, target} <- again(User, target),
         do: {:ok, %{account: account, target: target}}
  end

  defp again(_schema, nil), do: {:ok, nil}

  defp again(schema, %{id: id}) do
    case Repo.get(schema, id) do
      nil -> {:error, :not_found}
      row -> {:ok, row}
    end
  end

  defp affected(rows, opts) do
    people = Keyword.get(opts, :affected, &target_id/1).(rows)
    people |> Enum.reject(&(is_nil(&1) or &1 == opts[:by].id)) |> Enum.uniq()
  end

  defp target_id(%{target: nil}), do: []
  defp target_id(%{target: %{id: id}}), do: [id]

  defp needed?(:always, _people), do: true
  defp needed?(:never, _people), do: false
  defp needed?(nil, people), do: people != []

  defp reason(reason, needed?) when is_binary(reason) do
    reason = PlainText.clean(reason)

    cond do
      reason == "" and needed? -> {:error, :reason_required}
      reason == "" -> {:ok, nil}
      String.length(reason) > @max_reason -> {:error, :reason_too_long}
      true -> {:ok, reason}
    end
  end

  defp reason(_none, true), do: {:error, :reason_required}
  defp reason(_none, false), do: {:ok, nil}

  defp role(%User{}, nil), do: :unknown
  defp role(%User{id: id}, %Account{owner_id: id}), do: :owner

  defp role(%User{} = user, %Account{id: id}) do
    case {Accounts.effective_role(user, id), Offers.admin?(user, id)} do
      {"owner", _admin?} -> :owner
      {_role, true} -> :account_admin
      _neither -> :unknown
    end
  end

  @doc """
  Adds an entry and its notices, for a change that already runs in a transaction, such as joining by
  invitation. Takes the options of \`record/3\`, with the ids of the people affected as \`:people\` and what changed
  as \`:details\`. Call \`NoticeMailer.wake/0\` once that transaction is done.
  """
  @spec insert(atom(), keyword()) :: {:ok, AdminLogEntry.t()}
  def insert(action, opts) do
    [by, account, target] = [opts[:by], opts[:account], opts[:target]]

    entry =
      Repo.insert!(%AdminLogEntry{
        actor_id: by && by.id,
        actor_email: by && by.email,
        actor_role: opts[:as] || :unknown,
        action: to_string(action),
        account_id: account && account.id,
        account_name: account && account.name,
        target_id: target && target.id,
        target_email: (target && target.email) || opts[:target_email],
        reason: opts[:reason],
        details: Map.new(opts[:details] || %{}, fn {key, value} -> {to_string(key), value} end)
      })

    notify(entry, opts[:people] || [])
    Appeals.settle(entry)
    {:ok, entry}
  end

  defp notify(%AdminLogEntry{id: log_id, inserted_at: at}, people) do
    people
    |> Enum.chunk_every(@notices_at_once)
    |> Enum.each(fn ids ->
      from(u in User, where: u.id in ^ids, select: {u.id, u.email})
      |> Repo.all()
      |> Enum.map(fn {id, email} ->
        %{id: Ecto.UUID.generate(), log_id: log_id, user_id: id, email: email, inserted_at: at}
      end)
      |> then(&Repo.insert_all(AdminNotice, &1))
    end)
  end

  @doc "One page of every entry, newest first, about or by an email containing the text: {rows, total}."
  def page(text \\\\ "", page \\\\ 0) do
    like = "%#{text}%"

    AdminLogEntry
    |> where(
      [l],
      ^(text == "") or like(l.actor_email, ^like) or like(l.target_email, ^like)
    )
    |> newest(page)
  end

  @doc """
  One page of an account's entries, newest first: what was done to the account, and to the logins of
  its members since they joined. {rows, total}.
  """
  def account_page(account_id, page \\\\ 0) do
    AdminLogEntry
    |> join(:left, [l], m in AccountMember,
      on: m.account_id == ^account_id and m.user_id == l.target_id
    )
    |> where(
      [l, m],
      l.account_id == ^account_id or (is_nil(l.account_id) and l.inserted_at >= m.inserted_at)
    )
    |> newest(page)
  end

  defp newest(query, page),
    do: query |> order_by(desc: :inserted_at, desc: :id) |> Admin.paged(page)
end
`;

const admin_log_entry = ({
  AppNameCamel,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.Accounts.AdminLogEntry do
  @moduledoc """
  Ecto schema for one thing an admin did to someone else's login or to an account. It has no
  changeset: entries are only added, by \`${ApiNameCamel}.Accounts.AdminLog\`, and the database refuses
  changing or deleting one.

  ## Examples

      ${AppNameCamel}.AuthRepo.all(${ApiNameCamel}.Accounts.AdminLogEntry)
  """
  use Ecto.Schema

  alias ${ApiNameCamel}.Accounts.{AdminAppeal, AdminNotice}

  @type t :: %__MODULE__{
          id: Ecto.UUID.t() | nil,
          actor_id: Ecto.UUID.t() | nil,
          actor_email: String.t() | nil,
          actor_role: atom(),
          action: String.t(),
          account_id: Ecto.UUID.t() | nil,
          account_name: String.t() | nil,
          target_id: Ecto.UUID.t() | nil,
          target_email: String.t() | nil,
          reason: String.t() | nil,
          details: map(),
          notices: [AdminNotice.t()] | Ecto.Association.NotLoaded.t(),
          appeals: [AdminAppeal.t()] | Ecto.Association.NotLoaded.t(),
          inserted_at: DateTime.t() | nil
        }

  @primary_key {:id, :binary_id, autogenerate: true}
  schema "admin_logs" do
    field(:actor_id, :binary_id)
    field(:actor_email, :string)
    field(:actor_role, Ecto.Enum, values: [:app_admin, :account_admin, :owner, :inviter, :unknown])
    field(:action, :string)
    field(:account_id, :binary_id)
    field(:account_name, :string)
    field(:target_id, :binary_id)
    field(:target_email, :string)
    field(:reason, :string)
    field(:details, :map, default: %{})
    has_many(:notices, AdminNotice, foreign_key: :log_id)
    has_many(:appeals, AdminAppeal, foreign_key: :log_id)

    timestamps(type: :utc_datetime_usec, updated_at: false)
  end
end
`;

const admin_notice = ({
  AppNameCamel,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.Accounts.AdminNotice do
  @moduledoc """
  Ecto schema for one person's notice of a log entry: whether it was emailed, and whether they
  hid it. See \`${ApiNameCamel}.Accounts.Notices\`.

  ## Examples

      ${AppNameCamel}.AuthRepo.all(${ApiNameCamel}.Accounts.AdminNotice)
  """
  use Ecto.Schema

  alias ${ApiNameCamel}.Accounts.AdminLogEntry

  @type t :: %__MODULE__{
          id: Ecto.UUID.t() | nil,
          log_id: Ecto.UUID.t() | nil,
          log: AdminLogEntry.t() | Ecto.Association.NotLoaded.t() | nil,
          user_id: Ecto.UUID.t() | nil,
          email: String.t() | nil,
          claimed_at: DateTime.t() | nil,
          emailed_at: DateTime.t() | nil,
          attempts: non_neg_integer(),
          dismissed_at: DateTime.t() | nil,
          inserted_at: DateTime.t() | nil
        }

  @primary_key {:id, :binary_id, autogenerate: true}
  schema "admin_notices" do
    belongs_to(:log, AdminLogEntry, type: :binary_id)
    field(:user_id, :binary_id)
    field(:email, :string)
    field(:claimed_at, :utc_datetime_usec)
    field(:emailed_at, :utc_datetime_usec)
    field(:attempts, :integer, default: 0)
    field(:dismissed_at, :utc_datetime_usec)

    timestamps(type: :utc_datetime_usec, updated_at: false)
  end
end
`;

const plain_text = ({
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.Accounts.PlainText do
  @moduledoc """
  Cleans what someone typed for others to read, such as a reason or an appeal, so what looks empty
  is empty and every database can store it.

  ## Examples

      ${ApiNameCamel}.Accounts.PlainText.clean("  Left the team ")
      # => "Left the team"
      ${ApiNameCamel}.Accounts.PlainText.clean("\\u200B")
      # => ""
  """
  @control ~r/[^\\P{Cc}\\n\\t]/u
  @visible ~r/[\\p{L}\\p{N}\\p{P}\\p{S}]/u
  @blank_letters ~r/[\\x{115F}\\x{1160}\\x{2800}\\x{3164}\\x{FFA0}]/u

  @doc "The text without control characters and outer spaces, or an empty one when nothing in it shows."
  @spec clean(String.t()) :: String.t()
  def clean(text) do
    text = text |> String.replace(@control, "") |> String.trim()
    if text |> String.replace(@blank_letters, "") |> String.match?(@visible), do: text, else: ""
  end
end
`;

const change_text = ({
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.Accounts.ChangeText do
  @moduledoc """
  Says in a sentence what a log entry changed, for the email, the notices and the log alike. The
  person it happened to reads "you"; everyone else reads their email.

  ## Examples

      ChangeText.sentence(log, user.id)
      # => "You were removed from Acme."
      ChangeText.sentence(log)
      # => "ada@example.com was removed from Acme."
      ChangeText.made_by(log)
      # => "An admin of Acme"
  """
  alias ${ApiNameCamel}.Accounts.AdminLogEntry

  @doc "What changed, to the reader with this user id."
  @spec sentence(AdminLogEntry.t(), Ecto.UUID.t() | nil) :: String.t()
  def sentence(%AdminLogEntry{} = log, reader_id \\\\ nil),
    do: say(log.action, who(log, reader_id), log.account_name, log.details)

  defp who(%{target_id: id}, id) when id != nil, do: %{they: "You", were: "were", their: "Your"}

  defp who(%{target_email: email}, _reader_id) do
    name = email || "Someone"
    %{they: name, were: "was", their: name <> "'s"}
  end

  @doc "Who made the change, without saying which admin."
  @spec made_by(AdminLogEntry.t()) :: String.t()
  def made_by(%AdminLogEntry{actor_role: :app_admin}), do: "An app admin"
  def made_by(%AdminLogEntry{actor_role: :unknown}), do: "An admin"
  def made_by(%AdminLogEntry{account_name: nil}), do: "An admin"
  def made_by(%AdminLogEntry{account_name: name}), do: "An admin of #{name}"

  defp say("user_locked", w, _account, _d), do: "#{w.their} login was locked."
  defp say("user_unlocked", w, _account, _d), do: "#{w.their} login was unlocked."
  defp say("app_tag_given", w, _account, d), do: "#{w.they} #{w.were} given #{d["tag"]} access."
  defp say("app_tag_taken", w, _account, d), do: "#{w.their} #{d["tag"]} access was removed."

  defp say("two_factor_reset", w, _account, _d),
    do: "#{w.their} two-factor sign-in was reset, and every session was signed out."

  defp say("sessions_revoked", w, _account, _d), do: "#{w.they} #{w.were} signed out everywhere."
  defp say("session_revoked", w, _account, _d), do: "One of #{lower(w.their)} sessions was signed out."
  defp say("passkey_removed", w, _account, d), do: "#{w.their} passkey#{named(d["label"])} was removed."
  defp say("provider_unlinked", w, _account, d), do: "#{w.their} #{d["provider"]} sign-in was unlinked."
  defp say("recovery_codes_reset", w, _account, _d), do: "#{w.their} recovery codes no longer work."

  defp say("account_disabled", _w, account, _d),
    do: "The account #{account} was disabled, with every account beneath it."

  defp say("account_enabled", _w, account, _d), do: "The account #{account} was enabled again."

  defp say("account_moved", _w, account, %{"to" => nil}),
    do: "The account #{account} is no longer beneath another account."

  defp say("account_moved", _w, account, d), do: "The account #{account} was moved beneath #{d["to"]}."
  defp say("account_renamed", _w, _account, d), do: "The account #{d["from"]} is now called #{d["to"]}."
  defp say("account_deleted", _w, account, _d), do: "The account #{account} was deleted."

  defp say("account_transferred", %{they: "You"}, account, _d), do: "You are now the owner of #{account}."
  defp say("account_transferred", w, account, _d), do: "#{w.they} is now the owner of #{account}."

  defp say("account_policy_changed", _w, account, d),
    do: "The sign-in rules of #{account} changed: #{Enum.map_join(d, ", ", &rule/1)}."

  defp say("account_admin_given", w, account, _d), do: "#{w.they} #{w.were} made an admin of #{account}."

  defp say("account_admin_taken", %{they: "You"}, account, _d),
    do: "You are no longer an admin of #{account}."

  defp say("account_admin_taken", w, account, _d), do: "#{w.they} is no longer an admin of #{account}."
  defp say("member_added", w, account, _d), do: "#{w.they} #{w.were} added to #{account}."
  defp say("member_removed", w, account, _d), do: "#{w.they} #{w.were} removed from #{account}."
  defp say("access_given", w, account, d), do: "#{w.they} #{w.were} given #{d["access"]} in #{account}."
  defp say("access_taken", w, account, d), do: "#{w.their} #{d["access"]} in #{account} was removed."
  defp say("access_offered", _w, account, d), do: "#{account} now offers #{d["access"]}."
  defp say("access_changed", _w, account, d), do: "What #{d["access"]} covers in #{account} changed."

  defp say("access_withdrawn", _w, account, d),
    do: "#{account} no longer offers #{d["access"]}, so nobody holds it there any more."

  defp say("group_created", _w, account, d), do: "The group #{d["to"]} was made in #{account}."

  defp say("group_changed", _w, account, d),
    do: "The group #{d["from"]} in #{account} changed. #{d["to"]} now gives #{Enum.join(d["tags"], ", ")}."

  defp say("group_deleted", _w, account, d),
    do: "The group #{d["from"]} in #{account} was deleted, with the access it gave."

  defp say("invitation_sent", w, account, _d), do: "#{w.they} #{w.were} invited#{into(account)}."

  defp say("invitation_resent", w, account, _d),
    do: "#{w.their} invitation#{into(account)} was sent again."

  defp say("confirmation_resent", w, _account, _d), do: "#{w.their} confirmation email was sent again."

  defp say("invitation_withdrawn", w, account, _d),
    do: "#{w.their} invitation#{into(account)} was withdrawn."

  defp say("plan_switched", _w, account, d), do: "The plan of #{account} is now #{d["plan"]}."
  defp say("plan_canceled", _w, account, d), do: "The plan #{d["plan"]} of #{account} was canceled."
  defp say("plan_resumed", _w, account, d), do: "The plan #{d["plan"]} of #{account} continues."

  defp say("appeal_declined", w, account, %{"appealed" => "member_removed"}),
    do: "#{w.their} appeal against leaving #{account} was declined."

  defp say("appeal_declined", w, account, %{"appealed" => "account_disabled"}),
    do: "#{w.their} appeal for the disabled account #{account} was declined."

  defp say("appeal_declined", w, _account, _d), do: "#{w.their} appeal against the lock was declined."

  defp lower("Your"), do: "your"
  defp lower(email), do: email

  defp named(nil), do: ""
  defp named(label), do: " " <> label

  defp into(nil), do: ""
  defp into(account), do: " to " <> account

  defp rule({"require_2fa", true}), do: "two-factor is required"
  defp rule({"require_2fa", false}), do: "two-factor is not required"
  defp rule({"allow_email_codes", true}), do: "emailed codes are allowed"
  defp rule({"allow_email_codes", false}), do: "emailed codes are not allowed"
end
`;

const notices = ({
  AppNameCamel,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.Accounts.Notices do
  @moduledoc """
  What admins changed for a person, as that person sees it, and the emails about it that still have
  to be sent.

  ## Examples

      {notices, total} = Notices.page(user)
      {:ok, _notice} = Notices.dismiss(user, notice_id)
      Notices.claim()
  """
  import Ecto.Query

  alias ${ApiNameCamel}.Accounts.{AdminNotice, User}
  alias ${ApiNameCamel}.Admin

  alias ${AppNameCamel}.AuthRepo, as: Repo

  @max_attempts 5
  @claim_minutes 5

  @doc "How often sending one notice is tried."
  def max_attempts, do: @max_attempts

  @doc "One page of the user's notices they did not hide, newest first, each with its log entry: {rows, total}."
  def page(%User{id: user_id}, page \\\\ 0) do
    {rows, total} =
      from(n in AdminNotice,
        where: n.user_id == ^user_id and is_nil(n.dismissed_at),
        order_by: [desc: n.inserted_at, desc: n.id]
      )
      |> Admin.paged(page)

    {Repo.preload(rows, :log), total}
  end

  @doc "The user's own notice with its log entry, or nil."
  def get(%User{id: user_id}, id) do
    with {:ok, id} <- Ecto.UUID.cast(id),
         %AdminNotice{} = notice <- Repo.get_by(AdminNotice, id: id, user_id: user_id) do
      Repo.preload(notice, :log)
    else
      _missing -> nil
    end
  end

  @doc "Hides the notice of a removal. A lock or a disabled account stays shown."
  def dismiss(%User{} = user, id) do
    case get(user, id) do
      nil -> {:error, :not_found}
      %{log: %{action: "member_removed"}} = notice -> hide(notice)
      _other -> {:error, :not_dismissable}
    end
  end

  defp hide(notice),
    do: notice |> Ecto.Changeset.change(dismissed_at: DateTime.utc_now()) |> Repo.update()

  @doc """
  Takes the oldest notice still to be emailed, so no other server sends it, or nil. When it is not
  marked \`emailed/1\` within a few minutes it can be taken again, up to five times.
  """
  def claim do
    lapsed = DateTime.add(DateTime.utc_now(), -@claim_minutes, :minute)

    unsent =
      from(n in AdminNotice,
        where: is_nil(n.emailed_at) and n.attempts < @max_attempts,
        where: is_nil(n.claimed_at) or n.claimed_at < ^lapsed
      )

    unsent
    |> order_by([:inserted_at, :id])
    |> limit(1)
    |> select([n], n.id)
    |> Repo.one()
    |> take(unsent)
  end

  defp take(nil, _unsent), do: nil

  defp take(id, unsent) do
    mine = where(unsent, [n], n.id == ^id)

    case Repo.update_all(mine, set: [claimed_at: DateTime.utc_now()], inc: [attempts: 1]) do
      {1, _} -> AdminNotice |> Repo.get!(id) |> Repo.preload(:log)
      {0, _} -> claim()
    end
  end

  @doc "Marks a claimed notice as sent."
  def emailed(%AdminNotice{} = notice),
    do: notice |> Ecto.Changeset.change(emailed_at: DateTime.utc_now()) |> Repo.update()
end
`;

const notice_mailer = ({
  AppNameSnake,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.Accounts.NoticeMailer do
  @moduledoc """
  Emails people what an admin changed for them. A change wakes it as soon as it is committed, and it
  looks again every few minutes, for emails that failed and changes made on a server that stopped. The
  request that made the change never waits for it.

  Off in tests, where a test calls \`sweep/0\` itself:

      config :${AppNameSnake}_${ApiNameSnake}, :notice_mailer, false

  ## Examples

      {:ok, _pid} = NoticeMailer.start_link([])
      NoticeMailer.wake()
      2 = NoticeMailer.sweep()
  """
  use GenServer

  require Logger

  alias ${ApiNameCamel}.Accounts.{AdminNotice, Appeals, Notices, UserNotifier}
  alias ${ApiNameCamel}.UIUrl

  @again_every :timer.minutes(5)

  @doc "Starts the mailer, unless config turns it off."
  def start_link(_opts), do: GenServer.start_link(__MODULE__, nil, name: __MODULE__)

  @doc "Has the emails sent that are waiting. Does nothing while the mailer is off."
  def wake, do: GenServer.cast(__MODULE__, :sweep)

  @impl true
  def init(_arg) do
    case Application.get_env(:${AppNameSnake}_${ApiNameSnake}, :notice_mailer, true) do
      true ->
        {:ok, _timer} = :timer.send_interval(@again_every, :sweep)
        {:ok, nil}

      false ->
        :ignore
    end
  end

  @impl true
  def handle_cast(:sweep, state), do: {:noreply, state, {:continue, :sweep}}

  @impl true
  def handle_info(:sweep, state), do: {:noreply, state, {:continue, :sweep}}

  @impl true
  def handle_continue(:sweep, state) do
    guarded_sweep()
    {:noreply, state}
  end

  defp guarded_sweep do
    sweep()
  rescue
    error -> Logger.error("Admin notices could not be read: #{Exception.message(error)}")
  catch
    :exit, reason -> Logger.error("Admin notices could not be read: #{inspect(reason)}")
  end

  @doc "Sends every email that is waiting and answers how many went out."
  def sweep, do: Notices.claim() |> sweep(0)

  defp sweep(nil, sent), do: sent
  defp sweep(%AdminNotice{} = notice, sent), do: sweep(Notices.claim(), sent + send_one(notice))

  defp send_one(notice) do
    case deliver(notice) do
      {:ok, _email} ->
        {:ok, _notice} = Notices.emailed(notice)
        1

      {:error, reason} ->
        failed(notice, reason)
        0
    end
  end

  defp deliver(%AdminNotice{log: log} = notice) do
    UserNotifier.deliver_account_change(notice, log,
      url: UIUrl.origin(%Plug.Conn{}),
      appeal?: Appeals.appealable?(log)
    )
  rescue
    error -> {:error, Exception.message(error)}
  catch
    :exit, reason -> {:error, reason}
  end

  defp failed(%AdminNotice{id: id, attempts: attempts}, reason) do
    if attempts < Notices.max_attempts(),
      do: Logger.warning("Admin notice #{id} was not emailed, will retry: #{inspect(reason)}"),
      else: Logger.error("Admin notice #{id} was given up: #{inspect(reason)}")
  end
end
`;

const admin_change = ({ ApiNameCamel }: ApiAppData) => `defmodule ${ApiNameCamel}.AdminChange do
  @moduledoc """
  Who makes a change and why, from a request, in the form every change to someone else takes them.
  See \`${ApiNameCamel}.Accounts.AdminLog.record/3\`.

  ## Examples

      Accounts.rename_account(account, params["name"], ${ApiNameCamel}.AdminChange.by(conn))
      ${ApiNameCamel}.AdminChange.body()
  """
  alias ${ApiNameCamel}.Accounts.AdminLog
  alias ${ApiNameCamel}.ApiSchemas

  @doc "The signed-in user and the reason they sent."
  @spec by(Plug.Conn.t()) :: keyword()
  def by(%{assigns: %{current_user: user}, params: params}),
    do: [by: user, reason: params["reason"]]

  @doc "The OpenAPI body of such a request: a reason, next to what else it takes."
  def body(required \\\\ [], properties \\\\ %{}),
    do: ApiSchemas.body(required, Map.put(properties, :reason, reason()))

  defp reason,
    do: %{
      type: ["string", "null"],
      maxLength: AdminLog.max_reason(),
      description: "Why. Required when it affects anyone but you, who are emailed it"
    }
end
`;

const page_param = ({ ApiNameCamel }: ApiAppData) => `defmodule ${ApiNameCamel}.PageParam do
  @moduledoc """
  Reads which page of a list a request asks for.

  ## Examples

      ${ApiNameCamel}.PageParam.page(%{"page" => "2"})
      # => 2
      ${ApiNameCamel}.PageParam.page(%{"page" => "x"})
      # => 0
  """
  @last 1_000_000

  @doc "The page asked for, from 0. Anything else is the first page."
  @spec page(map()) :: non_neg_integer()
  def page(%{"page" => page}) when is_binary(page) do
    case Integer.parse(page) do
      {number, ""} when number in 0..@last -> number
      _invalid -> 0
    end
  end

  def page(_params), do: 0
end
`;

const logs_tab = ({ ApiNameCamel }: ApiAppData) => `defmodule ${ApiNameCamel}.Admin.LogsTab do
  @moduledoc """
  The Admin page's Logs tab: every change admins made, by whom and why. It only reads: nobody can
  change or delete an entry.

  ## Examples

      <LogsTab.render logs={@logs} page={@logs_page} total={@logs_total} query={@log_query} />
  """
  use Phoenix.Component

  import ${ApiNameCamel}.Admin.Components

  alias ${ApiNameCamel}.Accounts.ChangeText

  attr(:logs, :list, required: true)
  attr(:page, :integer, required: true)
  attr(:total, :integer, required: true)
  attr(:query, :string, required: true)

  def render(assigns) do
    ~H"""
    <.panel title="Admin log">
      <.search id="admin-log-search" event="search_logs" value={@query} placeholder="Search by the email of the admin or the user" />
      <table class="table mt-2" id="admin-logs">
        <tr :for={l <- @logs}>
          <td>{l.inserted_at}</td>
          <td>{ChangeText.sentence(l)}</td>
          <td>{l.actor_email || "unknown"} ({words(l.actor_role)})</td>
          <td>{l.reason}</td>
        </tr>
      </table>
      <.pager list="logs" page={@page} total={@total} />
    </.panel>
    """
  end
end
`;

const account_log_json_controller = ({
  AppNameCamel,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.AccountLogJSONController do
  @moduledoc """
  For an account's admins: the log of what was changed in it and for its people, and the appeals of
  people removed from it. Nothing here, or anywhere, changes or deletes a log entry.

  ## Examples

      get("/accounts/:id/admin_logs", AccountLogJSONController, :index)
      get("/accounts/:id/appeals", AccountLogJSONController, :appeals)
      put("/account_appeals/:id", AccountLogJSONController, :decide)

  Appeals against a lock or a disabled account are for app admins, on the Admin page, and answer 404
  here. The bodies are built inline and declared in __openapi__/0 for mix swagger.update.
  """
  use ${ApiNameCamel}, :controller
  use ImmSpecNSwag.DeclareAuth

  import ${ApiNameCamel}.AccountErrors, only: [fail: 2]

  alias ${ApiNameCamel}.Accounts.{AdminAppeal, AdminLog, Appeals}
  alias ${ApiNameCamel}.{AdminChange, ApiSchemas, PageParam, ResponseBodies}
  alias ${ApiNameCamel}.Plugs.RequireAccess

  alias ${AppNameCamel}.AuthRepo, as: Repo

  action_fallback(${ApiNameCamel}.FallbackController)

  plug(
    RequireAccess,
    [tag: :account_admin, through: [account: :id]] when action in [:index, :appeals]
  )

  plug(
    RequireAccess,
    [tag: :account_admin, through: [account: {AdminAppeal, :account_id}, repo: Repo]]
    when action in [:decide]
  )

  @doc false
  def __openapi__ do
    decided = %{200 => ApiSchemas.data(ApiSchemas.account_appeal())}
    decision = %{type: "string", enum: ["reinstate", "decline"]}

    %{
      index: %{
        responses:
          ApiSchemas.refusals(%{200 => ApiSchemas.page(ApiSchemas.admin_log())}, [400, 401, 403])
      },
      appeals: %{
        responses:
          ApiSchemas.refusals(
            %{200 => ApiSchemas.page(ApiSchemas.account_appeal())},
            [400, 401, 403]
          )
      },
      decide: %{
        request: AdminChange.body(~w(decision reason), %{decision: decision}),
        responses: ApiSchemas.refusals(decided, [400, 401, 403, 404, 409, 422])
      }
    }
  end

  @doc "GET /api/accounts/:id/admin_logs: what was changed, newest first. Takes page, from 0."
  @auth access: [tag: :account_admin], owner: [account: :id]
  def index(conn, %{"id" => id} = params) do
    {logs, total} = AdminLog.account_page(id, PageParam.page(params))
    json(conn, logs |> Enum.map(&ResponseBodies.admin_log/1) |> ResponseBodies.page(total))
  end

  @doc "GET /api/accounts/:id/appeals: appeals of people removed, open ones first. Takes page, from 0."
  @auth access: [tag: :account_admin], owner: [account: :id]
  def appeals(conn, %{"id" => id} = params) do
    {appeals, total} = Appeals.account_page(id, PageParam.page(params))
    json(conn, appeals |> Enum.map(&ResponseBodies.account_appeal/1) |> ResponseBodies.page(total))
  end

  @doc "PUT /api/account_appeals/:id: adds the person back, or declines."
  @auth access: [tag: :account_admin], owner: [account: {AdminAppeal, :account_id}]
  def decide(conn, %{"id" => id} = params) do
    with {:ok, decision} <- decision(params["decision"]),
         %{log: %{action: "member_removed"}} <- Appeals.get(id) || {:error, :not_found},
         {:ok, _result} <- Appeals.decide(id, decision, AdminChange.by(conn)) do
      json(conn, id |> Appeals.get() |> ResponseBodies.account_appeal() |> ResponseBodies.data())
    else
      %AdminAppeal{} -> fail(conn, {:error, :not_found})
      error -> fail(conn, error)
    end
  end

  defp decision("reinstate"), do: {:ok, :reinstate}
  defp decision("decline"), do: {:ok, :decline}
  defp decision(_other), do: {:error, :nothing_chosen}
end
`;

/** Writes the admin log, its notices and mailer, the Logs tab and the endpoint of an account's log */
const add_auth_admin_log = (appData: ApiAppData) => {
  const { AuthLibDir } = appData;

  return generateFiles(
    [
      [join(AuthLibDir, "accounts"), "admin_log.ex", admin_log(appData)],
      [join(AuthLibDir, "accounts"), "admin_log_entry.ex", admin_log_entry(appData)],
      [join(AuthLibDir, "accounts"), "admin_notice.ex", admin_notice(appData)],
      [join(AuthLibDir, "accounts"), "change_text.ex", change_text(appData)],
      [join(AuthLibDir, "accounts"), "plain_text.ex", plain_text(appData)],
      [join(AuthLibDir, "accounts"), "notices.ex", notices(appData)],
      [join(AuthLibDir, "accounts"), "notice_mailer.ex", notice_mailer(appData)],
      [AuthLibDir, "admin_change.ex", admin_change(appData)],
      [AuthLibDir, "page_param.ex", page_param(appData)],
      [join(AuthLibDir, "admin"), "logs_tab.ex", logs_tab(appData)],
      [
        join(AuthLibDir, "controllers"),
        "account_log_json_controller.ex",
        account_log_json_controller(appData),
      ],
    ],
    "add_auth_admin_log",
  );
};

export { add_auth_admin_log };
