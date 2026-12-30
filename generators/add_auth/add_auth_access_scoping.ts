/**
 * Writes account access: tags and groups scoped to the app or an account, offers made to members, reach checks, the RequireAccess through: option and the access API.
 *
 * @module generators/add_auth/add_auth_access_scoping
 * @example
 * ```ts
 * import { add_auth_access_scoping } from "@/generators/add_auth/add_auth_access_scoping";
 * await add_auth_access_scoping(apiAppData);
 * ```
 */
import { join } from "@/utils/path";
import { generateFiles } from "..";
import { ApiAppData } from "../add_api";
import { migrationFilename } from "./add_auth_migration";

const offers = ({
  AppNameCamel,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.Accounts.Offers do
  @moduledoc """
  The tags and groups an account offers (\`${ApiNameCamel}.Accounts.AccountAccess\`) and the users who hold
  them (\`${ApiNameCamel}.Accounts.UserAccountAccess\`).

  Every account offers account_admin, there and beneath it, to whoever created it. That offer
  cannot be changed or removed, and the account's owner always holds it, so no account is left
  without an admin.

  ## Examples

      {:ok, [offer]} = Offers.add(account, %{"tag_ids" => ["reports"], "applies_to" => "subaccounts"}, by: admin)
      {:ok, _held} = Offers.give(offer, user, by: admin, reason: "Runs the reports")
      {:ok, 1} = Offers.take(offer, user, by: admin, reason: "Changed teams")

  Each takes the options of \`${ApiNameCamel}.Accounts.AdminLog.record/3\`, which logs it and emails whoever
  it affects.
  """
  import Ecto.Query
  import ${AppNameCamel}.Utils.Expiry, only: [unexpired: 1]

  alias ${ApiNameCamel}.Accounts

  alias ${ApiNameCamel}.Accounts.{
    Account,
    AccountAccess,
    AccountGroups,
    AdminLog,
    Reach,
    User,
    UserAccountAccess
  }

  alias ${AppNameCamel}.AuthRepo, as: Repo

  @admin "account_admin"

  @doc "True when the user holds account_admin for the account. False for a malformed id."
  def admin?(%User{} = user, account_id) do
    case Ecto.UUID.cast(account_id) do
      {:ok, id} -> user |> admin_reach() |> Map.has_key?(id)
      :error -> false
    end
  end

  @doc "The accounts the user administers, as the keys of a map."
  def admin_reach(%User{} = user), do: Reach.of(user, [@admin], [])

  @doc "The ids of everyone who holds account_admin for the account, there or from above."
  def admins(account_id) do
    above = Accounts.ancestor_ids(account_id)

    from(held in unexpired(UserAccountAccess),
      join: offer in assoc(held, :account_access),
      where: offer.tag_id == ^@admin,
      where:
        offer.account_id == ^account_id or
          (offer.account_id in ^above and offer.applies_to == :subaccounts),
      distinct: true,
      select: held.user_id
    )
    |> Repo.all()
  end

  @doc """
  Offers account_admin in the account and beneath it, and gives it to the user. It logs nothing: it
  is part of creating and transferring an account. An admin uses \`set_admin/4\`.
  """
  def make_admin(%Account{id: id}, %User{} = user) do
    with {:ok, offer} <- offer(%{account_id: id, tag_id: @admin, applies_to: :subaccounts}),
         do: hand_out(offer, user)
  end

  @doc "Makes the user an admin of the account and everything beneath it, or takes that back. The owner stays one, and so does who holds it from above."
  def set_admin(%Account{} = account, %User{} = user, true, opts) do
    AdminLog.record(:account_admin_given, on_user(opts, account, user), fn rows ->
      held? = account.id |> admin_offers() |> Enum.any?(&held?(&1, user))

      with {:ok, held} <- make_admin(rows.account, rows.target),
           do: Accounts.unless_same(held, held?, %{})
    end)
  end

  def set_admin(%Account{} = account, %User{} = user, false, opts) do
    AdminLog.record(:account_admin_taken, on_user(opts, account, user), fn _rows ->
      account.id |> admin_offers() |> Enum.map(&take_back(&1, user)) |> removed()
    end)
  end

  defp on_user(opts, account, user), do: Keyword.merge(opts, account: account, target: user)

  defp admin_offers(account_id),
    do:
      Repo.all(from(a in AccountAccess, where: a.account_id == ^account_id and a.tag_id == ^@admin))

  defp removed(results) do
    case Enum.find(results, &match?({:error, _reason}, &1)) do
      nil -> results |> Enum.map(&elem(&1, 1)) |> Enum.sum() |> removed_count()
      error -> error
    end
  end

  defp removed_count(0), do: {:error, :not_held_here}
  defp removed_count(count), do: {:ok, count}

  @typedoc "An account's offers, the tags and groups an admin may choose from, and its people."
  @type description :: %{
          access: [map()],
          tags: [map()],
          groups: [map()],
          people: [%{user_id: Ecto.UUID.t(), email: String.t()}]
        }

  @doc "The account's offers with their holders, and what an admin may choose from."
  @spec describe(Account.t()) :: description()
  def describe(%Account{id: id} = account) do
    %{
      access: id |> list() |> Enum.map(&show/1),
      tags: AccountGroups.tags(),
      groups: id |> AccountGroups.list() |> Enum.map(&AccountGroups.show/1),
      people: account |> Accounts.list_members() |> Enum.map(&Map.take(&1, [:user_id, :email]))
    }
  end

  defp list(account_id) do
    from(a in AccountAccess,
      where: a.account_id == ^account_id,
      order_by: [a.tag_id, a.group_id, a.applies_to, a.members],
      preload: [:group, holders: :user]
    )
    |> Repo.all()
  end

  defp show(%AccountAccess{} = offer) do
    offer
    |> Map.take([:id, :tag_id, :group_id, :applies_to, :members])
    |> Map.merge(%{
      label: label(offer),
      locked: default_admin?(offer),
      holders: offer.holders |> Enum.map(&show_holder/1) |> Enum.sort_by(& &1.email)
    })
  end

  defp label(%AccountAccess{tag_id: nil, group: group}), do: AccountGroups.label(group)
  defp label(%AccountAccess{tag_id: tag}), do: tag

  defp show_holder(%UserAccountAccess{user: user} = held),
    do: %{user_id: user.id, email: user.email, expires_at: held.expires_at}

  @doc "Offers the chosen tag_ids and group_ids with one reach. An identical offer is kept."
  def add(%Account{id: id} = account, attrs, opts) do
    AdminLog.record(:access_offered, Keyword.put(opts, :account, account), fn _rows ->
      before = ids(id)

      with {:ok, offers} <- offer_chosen(id, attrs) do
        labels = offers |> Enum.reject(&(&1.id in before)) |> Enum.map(&named/1)
        Accounts.unless_same(offers, labels == [], %{access: Enum.join(labels, ", ")})
      end
    end)
  end

  defp ids(account_id),
    do: Repo.all(from(a in AccountAccess, where: a.account_id == ^account_id, select: a.id))

  defp named(%AccountAccess{} = offer), do: offer |> Repo.preload(:group) |> label()

  defp offer_chosen(id, attrs) do
    tags = List.wrap(attrs["tag_ids"])
    groups = List.wrap(attrs["group_ids"])
    reach = attrs |> Map.take(["applies_to", "members"]) |> Map.put("account_id", id)

    with :ok <- AccountGroups.any_chosen(tags ++ groups),
         :ok <- AccountGroups.known_tags(tags),
         :ok <- AccountGroups.known_groups(id, groups) do
      (Enum.map(tags, &%{"tag_id" => &1}) ++ Enum.map(groups, &%{"group_id" => &1}))
      |> Enum.map(&Map.merge(reach, &1))
      |> offer_all()
    end
  end

  defp offer_all(rows) do
    Repo.transaction(fn ->
      Enum.map(rows, fn attrs ->
        case offer(attrs) do
          {:ok, offer} -> offer
          {:error, changeset} -> Repo.rollback(changeset)
        end
      end)
    end)
  end

  defp offer(attrs) do
    changeset = AccountAccess.changeset(%AccountAccess{}, attrs)

    with {:ok, %AccountAccess{} = wanted} <- Repo.insert(changeset, on_conflict: :nothing),
         do: {:ok, wanted |> identical() |> Repo.one!()}
  end

  defp identical(%AccountAccess{} = offer) do
    from(a in AccountAccess,
      where: a.account_id == ^offer.account_id,
      where: a.applies_to == ^offer.applies_to and a.members == ^offer.members
    )
    |> same_access(offer)
  end

  defp same_access(query, %AccountAccess{tag_id: nil, group_id: group}),
    do: where(query, [a], a.group_id == ^group)

  defp same_access(query, %AccountAccess{tag_id: tag}), do: where(query, [a], a.tag_id == ^tag)

  @doc "Changes how far an offer reaches."
  def update(%AccountAccess{} = offer, attrs, opts) do
    AdminLog.record(:access_changed, on_offer(opts, offer), fn _rows ->
      changeset = AccountAccess.reach_changeset(offer, attrs)

      with :ok <- unlocked(offer),
           {:ok, changed} <- Repo.update(changeset),
           do: Accounts.unless_same(changed, changeset.changes == %{}, %{access: named(offer)})
    end)
  end

  @doc "Withdraws an offer from the account and from everyone who held it."
  def remove(%AccountAccess{} = offer, opts) do
    AdminLog.record(:access_withdrawn, on_offer(opts, offer), fn _rows ->
      details = %{access: named(offer)}

      with :ok <- unlocked(offer),
           {:ok, removed} <- Repo.delete(offer),
           do: {:ok, removed, details}
    end)
  end

  defp on_offer(opts, %AccountAccess{id: id, account_id: account_id}),
    do:
      Keyword.merge(opts,
        account: %Account{id: account_id},
        affected: fn _rows ->
          Repo.all(
            from(h in UserAccountAccess, where: h.account_access_id == ^id, select: h.user_id)
          )
        end
      )

  defp unlocked(offer) do
    case default_admin?(offer) do
      true -> {:error, :locked}
      false -> :ok
    end
  end

  defp default_admin?(%AccountAccess{tag_id: @admin, applies_to: :subaccounts, members: false}),
    do: true

  defp default_admin?(%AccountAccess{}), do: false

  @doc """
  Gives an offer to someone who belongs to the account. Giving it again only changes until when.
  Takes \`:expires_at\` too.
  """
  def give(%AccountAccess{account_id: account_id} = offer, %User{} = user, opts) do
    AdminLog.record(:access_given, on_user(opts, %Account{id: account_id}, user), fn _rows ->
      before = holding(offer, user)

      with {:ok, held} <- hand_out(offer, user, Keyword.put(opts, :granted_by, opts[:by])) do
        same? = before != nil and before.expires_at == held.expires_at
        Accounts.unless_same(held, same?, %{access: named(offer), expires_at: held.expires_at})
      end
    end)
  end

  defp hand_out(%AccountAccess{id: id} = offer, %User{id: user_id} = user, opts \\\\ []) do
    attrs = Map.merge(Accounts.grant_details(opts), %{user_id: user_id, account_access_id: id})

    with :ok <- belongs(offer, user),
         :ok <- keeps_admin(offer, user, attrs.expires_at) do
      offer
      |> holding(user)
      |> Kernel.||(%UserAccountAccess{})
      |> UserAccountAccess.changeset(attrs)
      |> Repo.insert_or_update()
    end
  end

  defp holding(%AccountAccess{id: id}, %User{id: user_id}),
    do: Repo.get_by(UserAccountAccess, user_id: user_id, account_access_id: id)

  defp held?(offer, user), do: holding(offer, user) != nil

  @doc "Takes an offer from the user. Returns \`{:ok, count}\`."
  def take(%AccountAccess{account_id: account_id} = offer, %User{} = user, opts) do
    AdminLog.record(:access_taken, on_user(opts, %Account{id: account_id}, user), fn _rows ->
      with {:ok, count} <- take_back(offer, user),
           do: Accounts.unless_same(count, count == 0, %{access: named(offer)})
    end)
  end

  defp take_back(%AccountAccess{id: id} = offer, %User{id: user_id} = user) do
    with :ok <- keeps_admin(offer, user, :now) do
      {count, _} =
        from(h in UserAccountAccess, where: h.account_access_id == ^id and h.user_id == ^user_id)
        |> Repo.delete_all()

      {:ok, count}
    end
  end

  defp belongs(%AccountAccess{account_id: id}, user) do
    case Accounts.account_member?(id, user) do
      true -> :ok
      false -> {:error, :not_a_member}
    end
  end

  defp keeps_admin(_offer, _user, nil), do: :ok

  defp keeps_admin(%AccountAccess{account_id: id} = offer, %User{id: user_id}, _ends) do
    case default_admin?(offer) and Repo.get!(Account, id).owner_id == user_id do
      true -> {:error, :owner}
      false -> :ok
    end
  end

  @doc "What the user holds from the account itself, for a log entry, so \`restore/3\` can give it back."
  def held_details(account_id, user_id) do
    account_id
    |> held_from(user_id)
    |> preload(account_access: :group)
    |> Repo.all()
    |> Enum.map(
      &%{
        "offer_id" => &1.account_access_id,
        "access" => label(&1.account_access),
        "expires_at" => &1.expires_at
      }
    )
  end

  @doc "Gives the user back what \`held_details/2\` listed, except what expired or is not offered any more. Answers what they got."
  def restore(account_id, %User{} = user, held) do
    offers = Map.new(Repo.all(from(a in AccountAccess, where: a.account_id == ^account_id)), &{&1.id, &1})

    held
    |> List.wrap()
    |> Enum.filter(&(Map.has_key?(offers, &1["offer_id"]) and not past?(&1["expires_at"])))
    |> Enum.filter(fn %{"offer_id" => id, "expires_at" => expires_at} ->
      match?({:ok, _held}, hand_out(offers[id], user, expires_at: expires_at))
    end)
  end

  defp past?(nil), do: false

  defp past?(expires_at) do
    {:ok, at, _offset} = DateTime.from_iso8601(expires_at)
    DateTime.before?(at, DateTime.utc_now())
  end

  @doc "A query for everything the user holds from the account itself."
  def held_from(account_id, user_id) do
    offers = from(a in AccountAccess, where: a.account_id == ^account_id, select: a.id)

    from(held in UserAccountAccess,
      where: held.user_id == ^user_id and held.account_access_id in subquery(offers)
    )
  end
end
`;

const reach = ({
  AppNameCamel,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.Accounts.Reach do
  @moduledoc """
  Which accounts, and whose data in them, a user's account access covers.

  Only unexpired access counts, and only from an account the user belongs to, directly or from
  above. A group gives a tag only while it contains it. App-wide access is separate: see
  \`${ApiNameCamel}.Accounts.user_has_access?/3\`.

  ## Examples

      reach = Reach.of(user, ["reports"], [])
      # => %{account.id => true, sub_account.id => true}
      Reach.matches(reach, user, %{account: account.id, member: :none})
      # => [{account.id, nil}]
  """
  import Ecto.Query
  import ${AppNameCamel}.Utils.Expiry, only: [unexpired: 1]

  alias ${ApiNameCamel}.Accounts
  alias ${ApiNameCamel}.Accounts.{Account, AccountMember, GroupTag, User, UserAccountAccess}

  alias ${AppNameCamel}.AuthRepo, as: Repo

  @doc """
  Every account where the user holds any of the tags or groups, as \`%{account_id => members?}\`.
  \`members?\` is true when the access also covers data owned by the account's members.
  """
  def of(%User{} = user, tags, groups) do
    user
    |> held(tags, groups)
    |> Enum.filter(&Accounts.account_member?(&1.account_id, user))
    |> Enum.flat_map(&covered/1)
    |> Enum.reduce(%{}, fn {id, members}, reach ->
      Map.update(reach, id, members, &(&1 or members))
    end)
  end

  defp held(%User{id: user_id}, tags, groups) do
    from(held in unexpired(UserAccountAccess),
      join: access in assoc(held, :account_access),
      left_join: gt in GroupTag,
      on: gt.group_id == access.group_id,
      where: held.user_id == ^user_id,
      where: access.tag_id in ^tags or access.group_id in ^groups or gt.tag_id in ^tags,
      distinct: true,
      select: map(access, [:account_id, :applies_to, :members])
    )
    |> Repo.all()
  end

  defp covered(%{account_id: id, applies_to: :account, members: members}), do: [{id, members}]

  defp covered(%{account_id: id, applies_to: :subaccounts, members: members}),
    do: [id | Accounts.descendant_ids(id)] |> Accounts.active_ids() |> Enum.map(&{&1, members})

  @doc """
  The \`{account_id, member_id}\` pairs in reach that match an owner. Empty means no access.

  \`account\` and \`member\` are each an id, \`:list\` for any, or \`:none\` when the data has no such
  owner; nil is data whose owner is missing, which nobody reaches. Without a member the pair's
  second part is nil. An account's owner counts as its member even without a member row, and a
  user reaches their own data without \`members?\`.
  """
  def matches(reach, %User{} = user, %{account: account, member: member}),
    do: reach |> within(account) |> pairs(user, member)

  defp within(reach, any) when any in [:none, :list], do: reach
  defp within(reach, account_id), do: Map.take(reach, [account_id])

  defp pairs(reach, _user, :none), do: reach |> Map.keys() |> Enum.map(&{&1, nil})
  defp pairs(_reach, _user, nil), do: []

  defp pairs(reach, %User{id: user_id}, member) do
    reach
    |> Map.keys()
    |> direct_members(member)
    |> Enum.filter(fn {account_id, member_id} -> reach[account_id] or member_id == user_id end)
  end

  defp direct_members(account_ids, member) do
    members = from(m in AccountMember, select: {m.account_id, m.user_id})
    owners = from(a in Account, where: not is_nil(a.owner_id), select: {a.id, a.owner_id})

    [{members, :account_id, :user_id}, {owners, :id, :owner_id}]
    |> Enum.flat_map(fn {query, account_key, member_key} ->
      query
      |> where([row], field(row, ^account_key) in ^account_ids)
      |> only(member_key, member)
      |> Repo.all()
    end)
    |> Enum.uniq()
  end

  defp only(query, _key, :list), do: query
  defp only(query, key, member_id), do: where(query, [row], field(row, ^key) == ^member_id)
end
`;

const user_account_access = ({
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.Accounts.UserAccountAccess do
  @moduledoc """
  Ecto schema linking a user to a tag or group an account offers: the only way to hold access in
  an account. It counts while the user belongs to that account and until expires_at.

  ## Examples

      %${ApiNameCamel}.Accounts.UserAccountAccess{}
      |> ${ApiNameCamel}.Accounts.UserAccountAccess.changeset(%{user_id: user.id, account_access_id: access.id})
  """
  use Ecto.Schema
  import Ecto.Changeset

  alias ${ApiNameCamel}.Accounts.{AccountAccess, User}

  @foreign_key_type :binary_id

  @type t :: %__MODULE__{
          id: Ecto.UUID.t() | nil,
          user_id: Ecto.UUID.t() | nil,
          account_access_id: Ecto.UUID.t() | nil,
          user: User.t() | nil,
          account_access: AccountAccess.t() | nil,
          granted_by: Ecto.UUID.t() | nil,
          granter: User.t() | nil,
          reason: String.t() | nil,
          expires_at: DateTime.t() | nil,
          inserted_at: DateTime.t() | nil,
          updated_at: DateTime.t() | nil
        }

  @primary_key {:id, :binary_id, autogenerate: true}
  schema "user_account_access" do
    belongs_to(:user, User)
    belongs_to(:account_access, AccountAccess)
    belongs_to(:granter, User, foreign_key: :granted_by)
    field(:reason, :string)
    field(:expires_at, :utc_datetime)

    timestamps(type: :utc_datetime)
  end

  @doc "Casts and validates the link."
  def changeset(held, attrs) do
    held
    |> cast(attrs, [:user_id, :account_access_id, :granted_by, :reason, :expires_at])
    |> validate_required([:user_id, :account_access_id])
    |> validate_length(:reason, max: 500)
    |> unique_constraint([:user_id, :account_access_id])
  end
end
`;

const account_groups = ({
  AppNameCamel,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.Accounts.AccountGroups do
  @moduledoc """
  The account-scoped tags and groups an account can use, and the groups it makes for itself.

  Developers define the tags, and may define groups for every account. An account's own group is
  only for that account. Its id is generated, so it never matches a group a route names; routes
  see the tags inside it.

  ## Examples

      {:ok, group} = AccountGroups.create(account, "Finance", ["reports", "billing"], by: admin)
      {:ok, group} = AccountGroups.update(group, "Finance", ["reports"], by: admin, reason: "Less is needed")
      AccountGroups.list(account.id)

  Changes take the options of \`${ApiNameCamel}.Accounts.AdminLog.record/3\`.
  """
  import Ecto.Query

  alias ${ApiNameCamel}.Accounts

  alias ${ApiNameCamel}.Accounts.{
    AccessGroup,
    AccessTag,
    Account,
    AdminLog,
    GroupTag,
    UserAccountAccess
  }

  alias ${AppNameCamel}.AuthRepo, as: Repo

  @doc "Every account-scoped tag, as name and desc."
  def tags do
    from(t in AccessTag,
      where: t.scope == :account,
      order_by: t.name,
      select: map(t, [:name, :desc])
    )
    |> Repo.all()
  end

  @doc "The groups the account can use: the shared ones and its own."
  def list(account_id) do
    from(g in AccessGroup,
      where: g.scope == :account and (is_nil(g.account_id) or g.account_id == ^account_id),
      order_by: [g.label, g.name],
      preload: :tags
    )
    |> Repo.all()
  end

  @doc "A group as the API renders it. \`own\` marks one the account made."
  def show(%AccessGroup{} = group),
    do: %{
      id: group.name,
      label: label(group),
      tags: group.tags |> Enum.map(& &1.name) |> Enum.sort(),
      own: group.account_id != nil
    }

  @doc "The name people see."
  def label(%AccessGroup{label: nil, name: name}), do: name
  def label(%AccessGroup{label: label}), do: label

  @doc "\`{:error, :nothing_chosen}\` for an empty choice."
  def any_chosen([]), do: {:error, :nothing_chosen}
  def any_chosen(_names), do: :ok

  @doc "\`{:error, :unknown_tag}\` unless every name is an account-scoped tag."
  def known_tags(names), do: known(names, Enum.map(tags(), & &1.name), :unknown_tag)

  @doc "\`{:error, :unknown_group}\` unless the account can use every group."
  def known_groups(account_id, names),
    do: known(names, account_id |> list() |> Enum.map(& &1.name), :unknown_group)

  defp known(names, known, error) do
    case names -- known do
      [] -> :ok
      _unknown -> {:error, error}
    end
  end

  @doc "Creates a group of account tags for this account alone."
  def create(%Account{id: id} = account, label, tags, opts) do
    AdminLog.record(:group_created, Keyword.put(opts, :account, account), fn _rows ->
      group = %AccessGroup{name: Ecto.UUID.generate(), account_id: id, scope: :account}

      with {:ok, group} <- save(group, label, tags),
           do: {:ok, group, %{to: label(group), tags: tag_names(group)}}
    end)
  end

  @doc "Renames an account's own group and replaces its tags."
  def update(%AccessGroup{account_id: id} = group, label, tags, opts) when id != nil do
    AdminLog.record(:group_changed, on_group(opts, group), fn _rows ->
      before = {label(group), tag_names(group)}

      with {:ok, group} <- save(group, label, tags) do
        now = {label(group), tag_names(group)}
        details = %{from: elem(before, 0), to: elem(now, 0), tags: elem(now, 1)}
        Accounts.unless_same(group, before == now, details)
      end
    end)
  end

  @doc "Deletes an account's own group, and the access given through it."
  def delete(%AccessGroup{account_id: id} = group, opts) when id != nil do
    AdminLog.record(:group_deleted, on_group(opts, group), fn _rows ->
      with {:ok, group} <- Repo.delete(group), do: {:ok, group, %{from: label(group)}}
    end)
  end

  defp on_group(opts, %AccessGroup{account_id: id, name: name}),
    do:
      Keyword.merge(opts, account: %Account{id: id}, affected: fn _rows -> holders(name) end)

  defp holders(name),
    do:
      Repo.all(
        from(held in UserAccountAccess,
          join: offer in assoc(held, :account_access),
          where: offer.group_id == ^name,
          distinct: true,
          select: held.user_id
        )
      )

  defp tag_names(%AccessGroup{name: name}),
    do:
      Repo.all(
        from(gt in GroupTag, where: gt.group_id == ^name, order_by: gt.tag_id, select: gt.tag_id)
      )

  defp save(%AccessGroup{name: name} = group, label, tags) do
    tags = tags |> List.wrap() |> Enum.uniq()

    with :ok <- any_chosen(tags),
         :ok <- known_tags(tags) do
      tags
      |> Enum.map(&GroupTag.changeset(%GroupTag{scope: :account}, %{group_id: name, tag_id: &1}))
      |> Enum.reduce(replacing_tags(group, label), &Ecto.Multi.insert(&2, {:tag, &1}, &1))
      |> Repo.transaction()
      |> saved()
    end
  end

  defp replacing_tags(%AccessGroup{name: name} = group, label) do
    Ecto.Multi.new()
    |> Ecto.Multi.insert_or_update(:group, AccessGroup.label_changeset(group, %{label: label}))
    |> Ecto.Multi.delete_all(:previous, from(gt in GroupTag, where: gt.group_id == ^name))
  end

  defp saved({:ok, %{group: group}}), do: {:ok, group}
  defp saved({:error, _step, changeset, _changes}), do: {:error, changeset}
end
`;

const account_access_controller = ({
  AppNameCamel,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.AccountAccessController do
  @moduledoc """
  What an account offers its people: access tags and groups, how far each reaches, who holds it,
  and the account's own groups. Every action needs account_admin for the account concerned.

  Each change answers with the account's whole access, so the UI shows one state.

  ## Examples

      get("/accounts/:id/access", AccountAccessController, :index)
      post("/accounts/:id/access", AccountAccessController, :create)
      put("/account_access/:id/users/:user_id", AccountAccessController, :give)
      post("/accounts/:id/access_groups", AccountAccessController, :create_group)

  The bodies are built inline and declared in __openapi__/0 for mix swagger.update.
  """
  use ${ApiNameCamel}, :controller
  use ImmSpecNSwag.DeclareAuth

  import ${ApiNameCamel}.AccountErrors, only: [fail: 2]

  alias ${ApiNameCamel}.{Accounts, AdminChange, ApiSchemas}
  alias ${ApiNameCamel}.Accounts.{AccessGroup, Account, AccountAccess, AccountGroups, Offers, User}
  alias ${ApiNameCamel}.Plugs.RequireAccess

  alias ${AppNameCamel}.AuthRepo, as: Repo

  action_fallback(${ApiNameCamel}.FallbackController)

  plug(
    RequireAccess,
    [tag: :account_admin, through: [account: :id]]
    when action in [:index, :create, :create_group]
  )

  plug(
    RequireAccess,
    [tag: :account_admin, through: [account: {AccountAccess, :account_id}, repo: Repo]]
    when action in [:update, :delete, :give, :take]
  )

  plug(
    RequireAccess,
    [tag: :account_admin, through: [account: {AccessGroup, :account_id}, repo: Repo]]
    when action in [:update_group, :delete_group]
  )

  @doc false
  def __openapi__ do
    access = %{200 => ApiSchemas.data(ApiSchemas.account_access())}
    created = %{201 => ApiSchemas.data(ApiSchemas.account_access())}
    added = ApiSchemas.refusals(created, [400, 401, 403, 422])
    row_changed = ApiSchemas.refusals(access, [400, 401, 404, 422])
    row_removed = ApiSchemas.refusals(access, [400, 401, 404, 422])
    offer_changed = ApiSchemas.refusals(row_changed, [409])
    offer_removed = ApiSchemas.refusals(row_removed, [409])

    reach = %{
      applies_to: %{type: "string", enum: ["account", "subaccounts"]},
      members: %{type: "boolean"}
    }

    group = %{label: %{type: "string", maxLength: 120}, tags: ApiSchemas.strings()}

    %{
      index: %{responses: ApiSchemas.refusals(access, [400, 401, 403])},
      create: %{
        request:
          AdminChange.body([], Map.merge(reach, %{tag_ids: ApiSchemas.strings(), group_ids: ApiSchemas.strings()})),
        responses: added
      },
      update: %{request: AdminChange.body([], reach), responses: offer_changed},
      delete: %{request: AdminChange.body(), responses: offer_removed},
      give: %{
        request:
          AdminChange.body([], %{
            expires_at: %{type: ["string", "null"], format: "date-time"}
          }),
        responses: offer_changed
      },
      take: %{request: AdminChange.body(), responses: offer_changed},
      create_group: %{request: AdminChange.body(~w(label tags), group), responses: added},
      update_group: %{
        request: AdminChange.body(~w(label tags), group),
        responses: row_changed
      },
      delete_group: %{request: AdminChange.body(), responses: row_removed}
    }
  end

  @doc "GET /api/accounts/:id/access: what the account offers, who holds it, and what can be added."
  @auth access: [tag: :account_admin], owner: [account: :id]
  def index(conn, %{"id" => id}), do: show(conn, id)

  @doc "POST /api/accounts/:id/access: offers the chosen tag_ids and group_ids."
  @auth access: [tag: :account_admin], owner: [account: :id]
  def create(conn, %{"id" => id} = params) do
    Account
    |> Repo.get!(id)
    |> Offers.add(params, AdminChange.by(conn))
    |> answer(put_status(conn, :created), id)
  end

  @doc "PATCH /api/account_access/:id: changes applies_to and members."
  @auth access: [tag: :account_admin], owner: [account: {AccountAccess, :account_id}]
  def update(conn, %{"id" => id} = params) do
    offer = Repo.get!(AccountAccess, id)
    offer |> Offers.update(params, AdminChange.by(conn)) |> answer(conn, offer.account_id)
  end

  @doc "DELETE /api/account_access/:id: withdraws it from everyone."
  @auth access: [tag: :account_admin], owner: [account: {AccountAccess, :account_id}]
  def delete(conn, %{"id" => id}) do
    offer = Repo.get!(AccountAccess, id)
    offer |> Offers.remove(AdminChange.by(conn)) |> answer(conn, offer.account_id)
  end

  @doc "PUT /api/account_access/:id/users/:user_id: gives it to someone in the account."
  @auth access: [tag: :account_admin], owner: [account: {AccountAccess, :account_id}]
  def give(conn, %{"id" => id, "user_id" => user_id} = params) do
    offer = Repo.get!(AccountAccess, id)

    opts = Keyword.put(AdminChange.by(conn), :expires_at, params["expires_at"])
    user_id |> Accounts.find_user() |> give_to(offer, opts) |> answer(conn, offer.account_id)
  end

  defp give_to(nil, _offer, _opts), do: {:error, :not_a_member}
  defp give_to(%User{} = user, offer, opts), do: Offers.give(offer, user, opts)

  @doc "DELETE /api/account_access/:id/users/:user_id: takes it from a user."
  @auth access: [tag: :account_admin], owner: [account: {AccountAccess, :account_id}]
  def take(conn, %{"id" => id, "user_id" => user_id}) do
    offer = Repo.get!(AccountAccess, id)

    user_id
    |> Accounts.find_user()
    |> take_from(offer, AdminChange.by(conn))
    |> answer(conn, offer.account_id)
  end

  defp take_from(nil, _offer, _opts), do: {:error, :not_a_member}
  defp take_from(%User{} = user, offer, opts), do: Offers.take(offer, user, opts)

  @doc "POST /api/accounts/:id/access_groups: makes a group of account tags for this account."
  @auth access: [tag: :account_admin], owner: [account: :id]
  def create_group(conn, %{"id" => id} = params) do
    Account
    |> Repo.get!(id)
    |> AccountGroups.create(params["label"], params["tags"], AdminChange.by(conn))
    |> answer(put_status(conn, :created), id)
  end

  @doc "PUT /api/account_access_groups/:id: renames the account's group and replaces its tags."
  @auth access: [tag: :account_admin], owner: [account: {AccessGroup, :account_id}]
  def update_group(conn, %{"id" => id} = params) do
    group = Repo.get!(AccessGroup, id)

    group
    |> AccountGroups.update(params["label"], params["tags"], AdminChange.by(conn))
    |> answer(conn, group.account_id)
  end

  @doc "DELETE /api/account_access_groups/:id: deletes the group and the access it gave."
  @auth access: [tag: :account_admin], owner: [account: {AccessGroup, :account_id}]
  def delete_group(conn, %{"id" => id}) do
    group = Repo.get!(AccessGroup, id)
    group |> AccountGroups.delete(AdminChange.by(conn)) |> answer(conn, group.account_id)
  end

  defp answer({:ok, _result}, conn, account_id), do: show(conn, account_id)
  defp answer(error, conn, _account_id), do: fail(conn, error)

  defp show(conn, account_id),
    do: json(conn, Account |> Repo.get!(account_id) |> Offers.describe() |> ${ApiNameCamel}.ResponseBodies.data())
end
`;

const account_errors_json = ({
  AppNameCamel: _AppNameCamel,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.AccountErrors do
  @moduledoc """
  Answers the error results of the account contexts with a status and a message the UI can turn
  into a sentence. A changeset is passed on for the controller's fallback.

  ## Examples

      ${ApiNameCamel}.AccountErrors.fail(conn, {:error, :not_a_member})
      # => 422 %{error: "not_a_member"}
  """
  import Plug.Conn, only: [put_status: 2]
  import Phoenix.Controller, only: [json: 2]

  alias ImmSpecNSwag.ImmErrorBody, as: ErrorBody

  @unprocessable [
    :cycle,
    :too_deep,
    :not_a_member,
    :invalid_invitation,
    :identifier_mismatch,
    :not_an_account_invitation,
    :nothing_chosen,
    :unknown_tag,
    :unknown_group,
    :reason_required,
    :reason_too_long,
    :invalid_token
  ]

  @doc "Answers why a form was refused: the messages by field, never what was typed or hashed."
  def refuse_form(conn, changeset),
    do: conn |> put_status(:unprocessable_entity) |> json(ErrorBody.field_errors(changeset))

  @doc "Renders the error, or returns a changeset error for action_fallback."
  @spec fail(Plug.Conn.t(), {:error, Ecto.Changeset.t()}) :: {:error, Ecto.Changeset.t()}
  @spec fail(Plug.Conn.t(), {:error, atom()}) :: Plug.Conn.t()
  def fail(_conn, {:error, %Ecto.Changeset{}} = error), do: error

  def fail(conn, {:error, reason}) do
    {status, message} = describe(reason)
    conn |> put_status(status) |> json(ErrorBody.error(message))
  end

  @spec describe(atom()) :: {Plug.Conn.status(), String.t() | atom()}
  defp describe(:not_found), do: {:not_found, "Not found"}
  defp describe(:user_not_found), do: {:not_found, "User not found"}
  defp describe(:forbidden), do: {:forbidden, "Forbidden"}
  defp describe(:own_appeal), do: {:forbidden, :own_appeal}
  defp describe(reason) when reason in @unprocessable, do: {:unprocessable_entity, reason}
  defp describe(reason), do: {:conflict, reason}
end
`;

const deny = ({
  AppNameCamel: _AppNameCamel,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.Plugs.Deny do
  @moduledoc """
  Ends a request a plug refuses: JSON for API requests, plain text for pages.

  ## Examples

      ${ApiNameCamel}.Plugs.Deny.deny(conn, :forbidden, "Forbidden")
  """
  import Plug.Conn
  import Phoenix.Controller, only: [get_format: 1, json: 2]

  alias ImmSpecNSwag.ImmErrorBody, as: ErrorBody

  @doc "Answers with the status and message, and halts."
  @spec deny(Plug.Conn.t(), Plug.Conn.status(), String.t()) :: Plug.Conn.t()
  def deny(conn, status, message),
    do: conn |> put_status(status) |> respond(get_format(conn), message) |> halt()

  @spec respond(Plug.Conn.t(), String.t() | nil, String.t()) :: Plug.Conn.t()
  defp respond(conn, "html", message),
    do: conn |> put_resp_content_type("text/plain") |> send_resp(conn.status, message)

  defp respond(conn, _format, message), do: json(conn, ErrorBody.error(message))
end
`;

const through = ({
  AppNameCamel,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.Plugs.RequireAccess.Through do
  @moduledoc """
  Finds who owns the data a request is about, from the \`through:\` option of
  \`${ApiNameCamel}.Plugs.RequireAccess\`, which lists the forms it takes.

  A row's owner is read past the tenant filter of \`${AppNameCamel}.Repo\`: the access check decides
  next, and the controller's own query is still filtered.

  When both owners are on rows they must be on the same schema, since one id names the row. A
  request can carry an id in its path and a JSON list of others in its body, and a controller may
  act on either, so the owners of all of them are returned.

  ## Examples

      through = Through.init(through: [account: {Note, :account_id}])
      Through.owners(conn, through)
      # => {:ok, [%{account: "6f1c...", member: :none}]}
  """
  import Ecto.Query

  @defaults [account: :none, member: :none, id: "id", repo: ${AppNameCamel}.Repo]

  @doc "Validates the option when the route compiles. Nil when the route has none."
  def init([]), do: nil

  def init([{:through, [_ | _] = opts}]) do
    through =
      @defaults
      |> Keyword.merge(opts)
      |> Map.new()
      |> Map.update!(:account, &source!(:account, &1))
      |> Map.update!(:member, &source!(:member, &1))
      |> Map.update!(:id, &to_string/1)

    case {map_size(through), through, row_schemas(through)} do
      {4, %{account: :none, member: :none}, _schemas} -> invalid!(opts)
      {4, _through, schemas} when length(schemas) < 2 -> through
      _unknown_option_or_two_schemas -> invalid!(opts)
    end
  end

  def init(other), do: invalid!(other)

  defp source!(_owner, any) when any in [:none, :list], do: any
  defp source!(:account, :current), do: :current
  defp source!(:member, :current), do: invalid!(member: :current)

  defp source!(_owner, {schema, key}) when is_atom(schema) and is_atom(key),
    do: {:row, schema, [], key}

  defp source!(_owner, {schema, [_ | _] = path}) when is_atom(schema),
    do: {:row, schema, Enum.drop(path, -1), List.last(path)}

  defp source!(_owner, param) when is_atom(param) and param not in [nil, true, false],
    do: {:param, Atom.to_string(param)}

  defp source!(_owner, param) when is_binary(param), do: {:param, param}
  defp source!(owner, source), do: invalid!([{owner, source}])

  defp row_schemas(%{account: account, member: member}),
    do: Enum.uniq(for {:row, schema, _path, _key} <- [account, member], do: schema)

  defp invalid!(value) do
    raise ArgumentError,
          "RequireAccess through: expects account: and/or member:, each {Schema, :column}, " <>
            "{Schema, [:assoc, :column]}, :request_param or :list (account: also :current), " <>
            "with optional id: and repo:, got: #{inspect(value)}"
  end

  @doc "Whether an owner is read from a row."
  def row?(through), do: row_schemas(through) != []

  @doc "Whether the route lists data and filters it itself."
  def list?(nil), do: false
  def list?(%{account: account, member: member}), do: :list in [account, member]

  @doc "One \`%{account: _, member: _}\` for each row the request names, or a single one without rows."
  def owners(conn, %{account: account, member: member} = through) do
    with {:ok, accounts} <- resolve(conn, account, through),
         {:ok, members} <- resolve(conn, member, through),
         do: {:ok, combine(accounts, members)}
  end

  defp combine({:rows, accounts}, {:rows, members}),
    do: Enum.map(accounts, fn {id, account} -> %{account: account, member: members[id]} end)

  defp combine({:rows, accounts}, member),
    do: accounts |> Map.values() |> Enum.map(&%{account: &1, member: member})

  defp combine(account, {:rows, members}),
    do: members |> Map.values() |> Enum.map(&%{account: account, member: &1})

  defp combine(account, member), do: [%{account: account, member: member}]

  defp resolve(_conn, any, _through) when any in [:none, :list], do: {:ok, any}
  defp resolve(conn, :current, _through), do: uuid(conn.assigns[:current_account_id])
  defp resolve(%{params: %{} = params}, {:param, name}, _through), do: uuid(params[name])
  defp resolve(_conn, {:param, _name}, _through), do: {:error, :bad_request}

  defp resolve(conn, {:row, schema, path, key}, %{id: id, repo: repo}) do
    [primary_key] = schema.__schema__(:primary_key)
    type = :type |> schema.__schema__(primary_key) |> id_type()

    with {:ok, ids} <- conn.params |> row_ids(id) |> cast_ids(type) do
      schema
      |> where([row], field(row, ^primary_key) in ^ids)
      |> select_owner(primary_key, path, key)
      |> repo.all(skip_account_id: true)
      |> all_found(length(ids))
    end
  end

  defp uuid(value) do
    case Ecto.UUID.cast(value) do
      {:ok, id} -> {:ok, id}
      :error -> {:error, :bad_request}
    end
  end

  defp id_type(:binary_id), do: Ecto.UUID
  defp id_type(type), do: type

  defp row_ids(params, key) when is_list(params), do: Enum.flat_map(params, &row_ids(&1, key))

  defp row_ids(%{} = params, key),
    do: List.wrap(params[key]) ++ row_ids(List.wrap(params["_json"]), key)

  defp row_ids(id, _key), do: [id]

  defp cast_ids([], _type), do: {:error, :bad_request}

  defp cast_ids(ids, type) do
    cast = Enum.map(ids, &Ecto.Type.cast(type, &1))

    case Enum.all?(cast, &match?({:ok, id} when id != nil, &1)) do
      true -> {:ok, cast |> Enum.map(&elem(&1, 1)) |> Enum.uniq()}
      false -> {:error, :bad_request}
    end
  end

  defp select_owner(query, primary_key, path, key) do
    path
    |> Enum.reduce(from(row in query, as: :row), fn association, joined ->
      from([..., last] in joined, left_join: next in assoc(last, ^association))
    end)
    |> select([..., owner], {field(as(:row), ^primary_key), field(owner, ^key)})
  end

  defp all_found(rows, count) when length(rows) == count, do: {:ok, {:rows, Map.new(rows)}}
  defp all_found(_rows, _count), do: {:error, :not_found}
end
`;

const scope_access_to_app_or_account = ({
  AppNameCamel,
}: ApiAppData) => `defmodule ${AppNameCamel}.AuthRepo.Migrations.ScopeAccessToAppOrAccount do
  @moduledoc """
  Splits access into app and account scope.

  Every link carries the scope of the tag or group it points at, and its foreign key covers the
  name and the scope together. An app tag or group can therefore never be put on an account, an
  account one can never be given app-wide, and a group only holds tags of its own scope.

  Each existing account gets the account_admin tag, held by its owner and by its admins, whose
  role becomes member. Grants limited to one account used app tags, so they are dropped, and so
  is all account access on the way back: neither direction ever widens access.

  SQLite cannot add a foreign key to a table, so group_tags and user_access are rebuilt.
  """
  use Ecto.Migration

  @sqlite_uuid "(lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', abs(random()) % 4 + 1, 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6))))"
  @grant_columns "id, user_id, tag_id, group_id, granted_by, reason, expires_at, inserted_at, updated_at"

  def up do
    Enum.each(["access_tags", "access_groups"], &add_scope/1)
    add_group_owner()

    rebuild_group_tags(
      scoped_link("group_id", "access_groups"),
      scoped_link("tag_id", "access_tags")
    )

    rebuild_user_access()
    create_account_access()
    create_user_account_access()
    add_account_admin()
    execute("DROP TABLE account_access")
    execute("DROP TABLE account_access_groups")
  end

  def down do
    restore_admin_role()
    execute("DROP TABLE user_account_access")
    execute("DROP TABLE account_access_tags_and_groups")
    restore_user_access()
    execute("DELETE FROM access_groups WHERE scope = 'account'")
    execute("DELETE FROM access_tags WHERE scope = 'account'")

    rebuild_group_tags(
      plain_link("group_id", "access_groups"),
      plain_link("tag_id", "access_tags")
    )

    remove_group_owner()
    Enum.each(["access_tags", "access_groups"], &remove_scope/1)
    restore_account_access()
  end

  defp add_scope(table) do
    execute("""
    ALTER TABLE #{table} ADD COLUMN scope text NOT NULL DEFAULT 'app'
    CHECK (scope IN ('app', 'account'))
    """)

    unique_index_on(table, "name_scope", "name, scope")
  end

  defp remove_scope(table) do
    execute("DROP INDEX #{table}_name_scope_index")
    execute("ALTER TABLE #{table} DROP COLUMN scope")
  end

  defp add_group_owner do
    execute("ALTER TABLE access_groups ADD COLUMN label text")

    execute("""
    ALTER TABLE access_groups ADD COLUMN account_id uuid
    REFERENCES accounts (id) ON DELETE CASCADE
    CHECK (account_id IS NULL OR scope = 'account')
    """)

    index_on("access_groups", "account_id")
  end

  defp remove_group_owner do
    execute("DROP INDEX access_groups_account_id_index")

    Enum.each(
      ["account_id", "label"],
      &execute("ALTER TABLE access_groups DROP COLUMN #{&1}")
    )
  end

  defp rebuild_group_tags(group_link, tag_link) do
    execute("""
    CREATE TABLE group_tags_new (
      group_id text NOT NULL,
      tag_id text NOT NULL,
      scope text NOT NULL DEFAULT 'app',
      #{row_times()},
      #{group_link},
      #{tag_link}
    )
    """)

    execute("""
    INSERT INTO group_tags_new (group_id, tag_id, inserted_at, updated_at)
    SELECT group_id, tag_id, inserted_at, updated_at FROM group_tags
    """)

    replace("group_tags")
    index_on("group_tags", "tag_id")
    unique_index_on("group_tags", "group_id_tag_id", "group_id, tag_id")
  end

  defp rebuild_user_access do
    execute("""
    CREATE TABLE user_access_new (
      #{id()},
      user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
      tag_id text NOT NULL,
      group_id text,
      scope text NOT NULL DEFAULT 'app' CHECK (scope = 'app'),
      #{grant_details()},
      #{row_times()},
      #{scoped_link("tag_id", "access_tags")},
      #{scoped_link("group_id", "access_groups")}
    )
    """)

    copy_grants("WHERE account_id IS NULL")
    unique_index_on("user_access", "direct", "user_id, tag_id", "group_id IS NULL")
    unique_index_on("user_access", "group", "user_id, tag_id, group_id", "group_id IS NOT NULL")
  end

  defp restore_user_access do
    execute("""
    CREATE TABLE user_access_new (
      #{id()},
      user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
      tag_id text NOT NULL,
      group_id text,
      account_id uuid REFERENCES accounts (id) ON DELETE CASCADE,
      #{grant_details()},
      #{row_times()},
      #{plain_link("tag_id", "access_tags")},
      #{plain_link("group_id", "access_groups")}
    )
    """)

    copy_grants("")
    index_on("user_access", "account_id")

    Enum.each(
      [
        {"direct_global", "user_id, tag_id", "group_id IS NULL AND account_id IS NULL"},
        {"direct_account", "user_id, tag_id, account_id",
         "group_id IS NULL AND account_id IS NOT NULL"},
        {"group_global", "user_id, tag_id, group_id",
         "group_id IS NOT NULL AND account_id IS NULL"},
        {"group_account", "user_id, tag_id, group_id, account_id",
         "group_id IS NOT NULL AND account_id IS NOT NULL"}
      ],
      fn {name, columns, where} -> unique_index_on("user_access", name, columns, where) end
    )
  end

  defp copy_grants(where) do
    execute(
      "INSERT INTO user_access_new (#{@grant_columns}) SELECT #{@grant_columns} FROM user_access #{where}"
    )

    replace("user_access")
    index_on("user_access", "user_id")
  end

  defp create_account_access do
    execute("""
    CREATE TABLE account_access_tags_and_groups (
      #{id()},
      account_id uuid NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
      tag_id text,
      group_id text,
      scope text NOT NULL DEFAULT 'account' CHECK (scope = 'account'),
      applies_to text NOT NULL DEFAULT 'account' CHECK (applies_to IN ('account', 'subaccounts')),
      members boolean NOT NULL DEFAULT false,
      #{row_times()},
      CHECK ((tag_id IS NULL) <> (group_id IS NULL)),
      #{scoped_link("tag_id", "access_tags")},
      #{scoped_link("group_id", "access_groups")}
    )
    """)

    Enum.each(["tag", "group"], fn kind ->
      unique_index_on(
        "account_access_tags_and_groups",
        kind,
        "account_id, #{kind}_id, applies_to, members",
        "#{kind}_id IS NOT NULL"
      )
    end)
  end

  defp create_user_account_access do
    execute("""
    CREATE TABLE user_account_access (
      #{id()},
      user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
      account_access_id uuid NOT NULL
        REFERENCES account_access_tags_and_groups (id) ON DELETE CASCADE,
      #{grant_details()},
      #{row_times()}
    )
    """)

    index_on("user_account_access", "account_access_id")

    unique_index_on(
      "user_account_access",
      "user_id_account_access_id",
      "user_id, account_access_id"
    )
  end

  defp add_account_admin do
    execute("""
    INSERT INTO access_tags (name, "desc", scope, inserted_at, updated_at)
    VALUES ('account_admin', 'Manage an account', 'account', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    """)

    execute("""
    INSERT INTO account_access_tags_and_groups
      (account_id, tag_id, applies_to, members, inserted_at, updated_at)
    SELECT id, 'account_admin', 'subaccounts', false, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    FROM accounts
    """)

    execute("""
    INSERT INTO user_account_access (user_id, account_access_id, inserted_at, updated_at)
    SELECT holder.user_id, access.id, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    FROM account_access_tags_and_groups access
    JOIN (
      SELECT id AS account_id, owner_id AS user_id FROM accounts WHERE owner_id IS NOT NULL
      UNION
      SELECT account_id, user_id FROM account_members WHERE role IN ('owner', 'admin')
    ) holder ON holder.account_id = access.account_id
    """)

    execute("UPDATE account_members SET role = 'member' WHERE role = 'admin'")
  end

  defp restore_admin_role do
    execute("""
    UPDATE account_members SET role = 'admin' WHERE role = 'member' AND EXISTS (
      SELECT 1 FROM user_account_access held
      JOIN account_access_tags_and_groups access ON access.id = held.account_access_id
      WHERE held.user_id = account_members.user_id
        AND access.account_id = account_members.account_id
        AND access.tag_id = 'account_admin'
        AND access.applies_to = 'subaccounts'
        AND held.expires_at IS NULL
    )
    """)
  end

  defp restore_account_access do
    execute("""
    CREATE TABLE account_access (
      account_id uuid NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
      tag_id text NOT NULL,
      #{row_times()},
      #{plain_link("tag_id", "access_tags")}
    )
    """)

    index_on("account_access", "account_id")
    unique_index_on("account_access", "account_id_tag_id", "account_id, tag_id")

    execute("""
    CREATE TABLE account_access_groups (
      #{id()},
      account_id uuid NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
      group_id text NOT NULL,
      #{row_times()},
      #{plain_link("group_id", "access_groups")}
    )
    """)

    unique_index_on("account_access_groups", "account_id_group_id", "account_id, group_id")
  end

  defp scoped_link(column, table),
    do: "FOREIGN KEY (#{column}, scope) REFERENCES #{table} (name, scope) ON DELETE CASCADE"

  defp plain_link(column, table),
    do: "FOREIGN KEY (#{column}) REFERENCES #{table} (name) ON DELETE CASCADE"

  defp replace(table) do
    execute("DROP TABLE #{table}")
    execute("ALTER TABLE #{table}_new RENAME TO #{table}")
  end

  defp index_on(table, column),
    do: execute("CREATE INDEX #{table}_#{column}_index ON #{table} (#{column})")

  defp unique_index_on(table, name, columns),
    do: execute("CREATE UNIQUE INDEX #{table}_#{name}_index ON #{table} (#{columns})")

  defp unique_index_on(table, name, columns, where),
    do:
      execute(
        "CREATE UNIQUE INDEX #{table}_#{name}_index ON #{table} (#{columns}) WHERE #{where}"
      )

  defp grant_details do
    """
    granted_by uuid REFERENCES users (id) ON DELETE SET NULL,
      reason text,
      expires_at #{time_type()}\\
    """
  end

  defp row_times,
    do: "inserted_at #{time_type()} NOT NULL, updated_at #{time_type()} NOT NULL"

  defp time_type, do: dialect(postgres: "timestamp(0)", sqlite: "text")

  defp id,
    do:
      "id uuid PRIMARY KEY NOT NULL DEFAULT #{dialect(postgres: "gen_random_uuid()", sqlite: @sqlite_uuid)}"

  defp dialect(postgres: postgres, sqlite: sqlite) do
    case repo().__adapter__() do
      Ecto.Adapters.Postgres -> postgres
      _sqlite -> sqlite
    end
  end
end
`;

/** Writes every file of this part of auth */
const add_auth_access_scoping = (appData: ApiAppData) => {
  const { AuthLibDir, AuthMigrationsDir } = appData,
    accountsDir = join(AuthLibDir, "accounts");

  return generateFiles(
    [
      [accountsDir, "offers.ex", offers(appData)],
      [accountsDir, "reach.ex", reach(appData)],
      [accountsDir, "user_account_access.ex", user_account_access(appData)],
      [accountsDir, "account_groups.ex", account_groups(appData)],
      [
        join(AuthLibDir, "controllers"),
        "account_access_controller.ex",
        account_access_controller(appData),
      ],
      [join(AuthLibDir, "controllers"), "account_errors.ex", account_errors_json(appData)],
      [join(AuthLibDir, "plugs"), "deny.ex", deny(appData)],
      [join(AuthLibDir, "plugs/require_access"), "through.ex", through(appData)],
      [
        AuthMigrationsDir,
        migrationFilename(AuthMigrationsDir, "scope_access_to_app_or_account.exs"),
        scope_access_to_app_or_account(appData),
      ],
    ],
    "add_auth_access_scoping",
  );
};

export { add_auth_access_scoping };
