/**
 * Writes the account access tests and the shared auth test helpers.
 *
 * @module generators/add_auth/add_auth_account_access_tests
 * @example
 * ```ts
 * import { add_auth_account_access_tests } from "@/generators/add_auth/add_auth_account_access_tests";
 * await add_auth_account_access_tests(apiAppData);
 * ```
 */
import { join } from "@/utils/path";
import { generateFiles } from "..";
import { ApiAppData } from "../add_api";

const account_access_test = ({
  AppNameCamel,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.AccountAccessTest do
  @moduledoc "What the database refuses, how far account access reaches, and who holds it."
  use ${ApiNameCamel}.ConnCase, async: false

  import ${ApiNameCamel}.AuthTestHelpers
  import Ecto.Query

  alias Ecto.Adapters.SQL.Sandbox

  alias ${ApiNameCamel}.Accounts

  alias ${AppNameCamel}.AuthRepo, as: Repo

  alias ${ApiNameCamel}.Accounts.{
    AccessGroup,
    AccountAccess,
    AccountGroups,
    GroupTag,
    Offers,
    Reach,
    UserAccess,
    UserAccountAccess
  }

  setup do
    :ok = Sandbox.checkout(Repo)
    ${ApiNameCamel}.IthibatiHelpers.claim_instance!()
    Enum.each(["app_tag", "app_other"], &tag(&1, :app))
    Enum.each(["reports", "billing"], &tag(&1, :account))
    group("app_group", :app, ["app_tag"])
    group("team", :account, ["reports"])
    owner = user()
    a = account(owner, "A")
    b = account(owner, "B", a)
    {:ok, owner: owner, a: a, b: b, c: account(owner, "C", b), side: account(owner, "S", a)}
  end

  describe "the database refuses, past every changeset" do
    @now "2026-01-01 00:00:00"

    defp insert(table, columns) do
      {names, values} = Enum.unzip(columns)

      Repo.query(
        "INSERT INTO #{table} (#{Enum.join(names, ", ")}, inserted_at, updated_at) " <>
          "VALUES (#{Enum.map_join(values, ", ", &quoted/1)}, '#{@now}', '#{@now}')"
      )
    end

    defp quoted(nil), do: "NULL"
    defp quoted(value), do: "'#{value}'"

    defp refused!(table, columns) do
      assert {:error, error} = insert(table, columns)
      assert Exception.message(error) =~ ~r/constraint/i
    end

    test "app tags and groups on an account, whatever scope the row claims", %{a: a} do
      table = "account_access_tags_and_groups"

      for {column, name} <- [tag_id: "app_tag", group_id: "app_group"],
          scope <- ["account", "app"] do
        refused!(table, [{:account_id, a.id}, {:scope, scope}, {column, name}])
      end

      refused!(table, account_id: a.id, tag_id: "reports", group_id: "team")
      refused!(table, account_id: a.id)
      refused!(table, account_id: a.id, tag_id: "reports", applies_to: "everything")
      refused!(table, account_id: a.id, tag_id: "nobody_made_this")
      assert {:ok, _} = insert(table, account_id: a.id, tag_id: "reports")
      refused!(table, account_id: a.id, tag_id: "reports")
    end

    test "account tags and groups given app-wide", %{owner: owner} do
      for scope <- ["app", "account"] do
        refused!("user_access", user_id: owner.id, tag_id: "reports", scope: scope)

        refused!("user_access",
          user_id: owner.id,
          tag_id: "app_tag",
          group_id: "team",
          scope: scope
        )
      end

      assert {:ok, _} = insert("user_access", user_id: owner.id, tag_id: "app_tag")
    end

    test "groups that mix scopes, and scopes that change under a link" do
      for scope <- ["app", "account"] do
        refused!("group_tags", group_id: "team", tag_id: "app_tag", scope: scope)
        refused!("group_tags", group_id: "app_group", tag_id: "reports", scope: scope)
      end

      assert {:error, _} =
               Repo.query("UPDATE access_tags SET scope = 'app' WHERE name = 'reports'")

      assert {:error, _} =
               Repo.query("UPDATE access_groups SET scope = 'app' WHERE name = 'team'")
    end

    test "an app group owned by an account, and unknown scopes", %{a: a} do
      refused!("access_groups", name: "x", scope: "app", account_id: a.id)
      refused!("access_groups", name: "x", scope: "other")
      refused!("access_tags", name: "x", scope: "other")
    end

    test "holding the same offer twice", %{a: a, owner: owner} do
      offer = offer(a, tag: "reports")
      hold(offer, owner)
      refused!("user_account_access", user_id: owner.id, account_access_id: offer.id)
    end
  end

  describe "reach" do
    @beneath %{a: [:b, :c, :side], b: [:c], c: [], side: []}

    @tag timeout: :timer.minutes(3)
    test "every mix of offer, membership, account and owner", accounts do
      %{b: b} = accounts

      results =
        for kind <- [tag: "reports", group: "team"],
            applies_to <- [:account, :subaccounts],
            members <- [true, false],
            joined <- [:a, :b, :c, nil],
            target <- [:a, :b, :c, :side],
            owned_by <- [:account, :self, :member, :outsider] do
          user = user()
          joined && member(accounts[joined], user)
          b |> offer([kind, applies_to: applies_to, members: members]) |> hold(user)
          other = user()
          owned_by == :member && member(accounts[target], other)

          owner =
            %{account: :none, self: user.id, member: other.id, outsider: other.id}[owned_by]

          matches =
            user
            |> Reach.of(["reports"], [])
            |> Reach.matches(user, %{account: accounts[target].id, member: owner})

          Repo.delete_all(from(a in AccountAccess, where: a.tag_id == "reports" or a.group_id == "team"))

          expected =
            joined in [:a, :b] and
              (target == :b or (applies_to == :subaccounts and target in @beneath.b)) and
              case owned_by do
                :account -> true
                :self -> joined == target
                :member -> members
                :outsider -> false
              end

          {matches != [], expected,
           {kind, applies_to, members, joined, target, owned_by}}
        end

      assert length(results) == 512
      assert [] == for({got, expected, mix} <- results, got != expected, do: {mix, got, expected})
      assert Enum.any?(results, &elem(&1, 0)) and not Enum.all?(results, &elem(&1, 0))
    end

    test "an account's owner counts as a member without a member row", %{a: a, owner: owner} do
      Repo.delete_all(from(m in ${ApiNameCamel}.Accounts.AccountMember, where: m.account_id == ^a.id))
      user = member(a)
      a |> offer(tag: "reports", members: true) |> hold(user)
      reach = Reach.of(user, ["reports"], [])
      assert Reach.matches(reach, user, %{account: a.id, member: owner.id}) == [{a.id, owner.id}]
      assert Reach.matches(reach, user, %{account: :none, member: nil}) == []
    end

    test "access ends with its expiry, its group's tag, or the membership", %{a: a} do
      user = member(a)
      offer = offer(a, group: "team")
      held = hold(offer, user, expires_at: past())
      assert Reach.of(user, ["reports"], ["team"]) == %{}

      held |> Ecto.Changeset.change(expires_at: nil) |> Repo.update!()
      assert Reach.of(user, ["reports"], []) == %{a.id => false}
      Repo.delete_all(from(gt in GroupTag, where: gt.group_id == "team"))
      assert Reach.of(user, ["reports"], []) == %{}
      assert Reach.of(user, [], ["team"]) == %{a.id => false}

      {:ok, 1} = Accounts.remove_account_member(a, user, by())
      assert Reach.of(user, [], ["team"]) == %{}
      refute Repo.get_by(UserAccountAccess, user_id: user.id, account_access_id: offer.id)
    end

    test "access given here never counts app-wide or in a token", %{a: a, owner: owner} do
      a |> offer(tag: "reports", applies_to: :subaccounts, members: true) |> hold(owner)
      refute Accounts.user_has_access?(owner, ["reports"], ["team"])
      assert Accounts.user_access(owner) == %{tags: [], groups: []}
    end
  end

  describe "account_admin" do
    test "comes with each new account and reaches beneath it", %{owner: owner, a: a, c: c} do
      assert Offers.admin?(owner, c.id)
      refute Offers.admin?(user(), a.id)
      refute Offers.admin?(owner, "nope")

      assert [%{tag_id: "account_admin", applies_to: :subaccounts, members: false, locked: true}] =
               Offers.describe(a).access
    end

    test "is given to a member, who then manages everything beneath", %{a: a, b: b, c: c} do
      user = member(b)
      refute Offers.admin?(user, b.id)
      {:ok, _} = b |> admin_offer() |> Offers.give(user, by())
      assert Offers.admin?(user, b.id) and Offers.admin?(user, c.id)
      refute Offers.admin?(user, a.id)
      assert %{admin: true, role: "member"} = find(Accounts.list_members(c), user)
    end

    defp admin_offer(account),
      do:
        Repo.get_by!(AccountAccess,
          account_id: account.id,
          tag_id: "account_admin",
          applies_to: :subaccounts,
          members: false
        )

    defp find(people, user), do: Enum.find(people, &(&1.user_id == user.id))

    test "its default offer is locked and the owner keeps it", %{a: a, owner: owner} do
      offer = admin_offer(a)
      assert {:error, :locked} = Offers.update(offer, %{"members" => true}, by())
      assert {:error, :locked} = Offers.remove(offer, by())
      assert {:error, :owner} = Offers.take(offer, owner, by())
      assert {:error, :owner} = Offers.give(offer, owner, by(expires_at: past()))
      assert {:ok, _} = Offers.give(offer, owner, by())
    end

    test "a transfer makes the new owner an admin and frees the previous one", context do
      %{a: a, owner: owner} = context
      next = member(a)
      {:ok, a} = Accounts.transfer_account_ownership(a, next, by())
      assert Offers.admin?(next, a.id) and Offers.admin?(owner, a.id)
      assert {:error, :owner} = a |> admin_offer() |> Offers.take(next, by())
      assert {:ok, 1} = a |> admin_offer() |> Offers.take(owner, by())
      refute Offers.admin?(owner, a.id)
    end
  end

  describe "offers" do
    test "several at once, kept when identical", %{a: a} do
      attrs = %{
        "tag_ids" => ["reports", "billing"],
        "group_ids" => ["team"],
        "applies_to" => "subaccounts",
        "members" => true
      }

      assert {:ok, [first, _, third]} = Offers.add(a, attrs, by())
      assert %{tag_id: "reports", applies_to: :subaccounts, members: true} = first
      assert %{tag_id: nil, group_id: "team"} = third
      assert {:ok, [again, _, _]} = Offers.add(a, attrs, by())
      assert again.id == first.id
      assert {:ok, [other]} = Offers.add(a, %{"tag_ids" => ["reports"]}, by())
      assert other.id != first.id
      assert {:error, %Ecto.Changeset{}} = Offers.update(other, Map.take(attrs, ["applies_to", "members"]), by())
    end

    test "only what the account can use", %{a: a, b: b} do
      {:ok, own} = AccountGroups.create(b, "B's", ["reports"], by())
      assert {:error, :nothing_chosen} = Offers.add(a, %{}, by())
      assert {:error, :unknown_tag} = Offers.add(a, %{"tag_ids" => ["app_tag"]}, by())
      assert {:error, :unknown_group} = Offers.add(a, %{"group_ids" => ["app_group"]}, by())
      assert {:error, :unknown_group} = Offers.add(a, %{"group_ids" => [own.name]}, by())
      assert {:ok, [_]} = Offers.add(b, %{"group_ids" => [own.name]}, by())

      assert {:error, %Ecto.Changeset{}} =
               Offers.add(a, %{"tag_ids" => ["reports"], "applies_to" => "everything"}, by())
    end

    test "only to people who belong, once each", %{a: a, b: b} do
      offer = offer(b, tag: "reports")
      above = member(a)
      assert {:error, :not_a_member} = Offers.give(offer, user(), by())
      assert {:ok, first} = Offers.give(offer, above, by(above, reason: "audit"))
      assert first.granted_by == above.id
      assert {:ok, second} = Offers.give(offer, above, by())
      assert {second.id, second.reason} == {first.id, "For a test"}
      assert {:ok, 1} = Offers.take(offer, above, by())
      assert {:ok, 0} = Offers.take(offer, above, by())
    end
  end

  describe "an account's own groups" do
    test "are created, changed and deleted with the access they gave", %{a: a, b: b} do
      user = member(a)
      {:ok, group} = AccountGroups.create(a, "Finance", ["reports", "reports"], by())
      {:ok, [offer]} = Offers.add(a, %{"group_ids" => [group.name]}, by())
      {:ok, _} = Offers.give(offer, user, by())
      assert Reach.of(user, ["reports"], []) == %{a.id => false}

      {:ok, group} = AccountGroups.update(group, "Money", ["billing"], by())
      assert Reach.of(user, ["reports"], []) == %{}
      assert Reach.of(user, ["billing"], []) == %{a.id => false}
      assert "Money" in Enum.map(Offers.describe(a).groups, & &1.label)
      refute "Money" in Enum.map(Offers.describe(b).groups, & &1.label)

      {:ok, _} = AccountGroups.delete(group, by())
      assert Reach.of(user, ["billing"], []) == %{}
      refute Repo.get(AccountAccess, offer.id)
    end

    test "cannot hold app tags, be empty, or pass as a group a route names", %{a: a} do
      assert {:error, :unknown_tag} = AccountGroups.create(a, "X", ["app_tag"], by())
      assert {:error, :nothing_chosen} = AccountGroups.create(a, "X", [], by())
      assert {:error, %Ecto.Changeset{}} = AccountGroups.create(a, " ", ["reports"], by())
      user = member(a)
      {:ok, group} = AccountGroups.create(a, "team", ["billing"], by())
      {:ok, [offer]} = Offers.add(a, %{"group_ids" => [group.name]}, by())
      {:ok, _} = Offers.give(offer, user, by())
      assert Reach.of(user, [], ["team"]) == %{}
    end

    test "go with the account", %{c: c} do
      {:ok, group} = AccountGroups.create(c, "Gone", ["reports"], by())
      {:ok, _} = Accounts.delete_account(c, by())
      refute Repo.get(AccessGroup, group.name)
    end
  end

  test "changes to who is in an account are announced", %{a: a, b: b, c: c} do
    Phoenix.PubSub.subscribe(${AppNameCamel}.PubSub, Accounts.members_topic())
    [a_id, b_id, c_id] = [a.id, b.id, c.id]
    joiner = user()

    {:ok, _} = Accounts.add_account_member(a, joiner, by())
    assert_received {:account_members_changed, [^a_id]}
    {:error, :already_member} = Accounts.add_account_member(a, joiner, by())
    refute_received {:account_members_changed, [^a_id]}
    {:ok, 1} = Accounts.remove_account_member(a, joiner, by())
    assert_received {:account_members_changed, [^a_id]}

    {:ok, moved} = Accounts.move_account(c, a_id, by())
    assert_received {:account_members_changed, [^c_id, ^b_id]}
    {:ok, _} = Accounts.delete_account(moved, by())
    assert_received {:account_members_changed, [^c_id, ^a_id]}
  end

  test "grants and account access stay in their own tables", %{owner: owner, a: a} do
    {:ok, _} = Accounts.grant_access(owner, "app_tag")
    a |> offer(tag: "reports") |> hold(owner)
    assert [%{tag_id: "app_tag"}] = Repo.all(from(u in UserAccess, where: u.user_id == ^owner.id))
  end
end
`;

const account_access_api_test = ({
  AppNameCamel,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.AccountAccessApiTest do
  @moduledoc "Every account access route, for every kind of caller."
  use ${ApiNameCamel}.ConnCase, async: false

  import ${ApiNameCamel}.AuthTestHelpers
  import Ecto.Query

  alias Ecto.Adapters.SQL.Sandbox

  alias ${ApiNameCamel}.Accounts
  alias ${ApiNameCamel}.Accounts.{AccountAccess, AccountGroups, Offers}
  alias ${ApiNameCamel}.Accounts.Reach

  alias ${AppNameCamel}.AuthRepo, as: Repo

  setup do
    :ok = Sandbox.checkout(Repo)
    ${ApiNameCamel}.IthibatiHelpers.claim_instance!()
    tag("app_tag", :app)
    Enum.each(["reports", "billing"], &tag(&1, :account))
    group("team", :account, ["reports"])
    owner = user()
    top = account(owner, "Top")
    account = account(owner, "Account", top)
    {:ok, owner: owner, top: top, account: account, child: account(owner, "Child", account)}
  end


  defp conn_for(nil), do: build_conn()
  defp conn_for(user), do: api(user)

  defp call(user, method, path, body \\\\ %{}) do
    body = Map.put_new(body, :reason, "For a test")
    user |> conn_for() |> dispatch(${ApiNameCamel}.Endpoint, method, "/api#{path}", body)
  end

  defp data(conn, status \\\\ 200), do: json_response(conn, status)["data"]

  defp routes(account, person) do
    offer = offer(account, tag: "billing")
    spare = offer(account, tag: "billing", members: true)
    {:ok, group} = AccountGroups.create(account, "Own", ["reports"], by())

    [
      {:get, "/accounts/#{account.id}/access", %{}, 200, 403},
      {:post, "/accounts/#{account.id}/access", %{tag_ids: ["reports"]}, 201, 403},
      {:patch, "/account_access/#{offer.id}", %{applies_to: "subaccounts"}, 200, 404},
      {:put, "/account_access/#{offer.id}/users/#{person.id}", %{}, 200, 404},
      {:delete, "/account_access/#{offer.id}/users/#{person.id}", %{}, 200, 404},
      {:delete, "/account_access/#{spare.id}", %{}, 200, 404},
      {:post, "/accounts/#{account.id}/access_groups", %{label: "G", tags: ["reports"]}, 201,
       403},
      {:put, "/account_access_groups/#{group.name}", %{label: "H", tags: ["billing"]}, 200, 404},
      {:delete, "/account_access_groups/#{group.name}", %{}, 200, 404}
    ]
  end

  test "each route answers each caller", context do
    %{owner: owner, top: top, account: account, child: child} = context
    {:ok, _} = Accounts.grant_access(outside = user(), "app_tag")

    [
      {:signed_out, nil, :signed_out},
      {:stranger, outside, :refused},
      {:plain_member, member(account), :refused},
      {:admin_of_child_only, admin(child), :refused},
      {:admin, admin(account), :allowed},
      {:admin_from_above, admin(top), :allowed},
      {:owner, owner, :allowed}
    ]
    |> Enum.each(fn {name, caller, expected} ->
      account
      |> routes(member(account))
      |> Enum.each(fn {method, path, body, allowed, refused} ->
        status = %{signed_out: 401, refused: refused, allowed: allowed}[expected]
        got = call(caller, method, path, body).status
        assert {name, method, path, got} == {name, method, path, status}
      end)

      Repo.delete_all(from(a in AccountAccess, where: a.tag_id == "billing"))
    end)
  end

  test "the whole flow changes what people reach", %{account: account, child: child} do
    admin = admin(account)
    person = member(account)
    path = "/accounts/#{account.id}"

    %{"groups" => groups} =
      admin
      |> call(:post, path <> "/access_groups", %{label: "Finance", tags: ["billing"]})
      |> data(201)

    assert %{"id" => group, "own" => true, "tags" => ["billing"]} =
             Enum.find(groups, &(&1["label"] == "Finance"))

    %{"access" => access} =
      admin
      |> call(:post, path <> "/access", %{group_ids: [group], applies_to: "subaccounts"})
      |> data(201)

    assert %{"id" => id, "applies_to" => "subaccounts", "members" => false, "holders" => []} =
             Enum.find(access, &(&1["label"] == "Finance"))

    reach = fn -> Reach.of(person, ["billing"], []) end
    assert reach.() == %{}

    admin |> call(:put, "/account_access/#{id}/users/#{person.id}", %{reason: "new"}) |> data()
    assert reach.() == %{account.id => false, child.id => false}

    admin
    |> call(:patch, "/account_access/#{id}", %{applies_to: "account", members: true})
    |> data()

    assert reach.() == %{account.id => true}

    body = %{expires_at: "2020-01-01T00:00:00Z"}
    admin |> call(:put, "/account_access/#{id}/users/#{person.id}", body) |> data()
    assert reach.() == %{}

    %{"access" => access} = admin |> call(:delete, "/account_access_groups/#{group}") |> data()
    refute Enum.any?(access, &(&1["id"] == id))
  end

  test "says what is wrong", %{owner: owner, account: account} do
    path = "/accounts/#{account.id}/access"
    default = Repo.get_by!(AccountAccess, account_id: account.id, tag_id: "account_admin").id
    billing = offer(account, tag: "billing").id

    [
      {:post, path, %{}, 422, "nothing_chosen"},
      {:post, path, %{tag_ids: ["app_tag"]}, 422, "unknown_tag"},
      {:post, path, %{group_ids: ["nope"]}, 422, "unknown_group"},
      {:patch, "/account_access/#{default}", %{members: true}, 409, "locked"},
      {:delete, "/account_access/#{default}", %{}, 409, "locked"},
      {:delete, "/account_access/#{default}/users/#{owner.id}", %{}, 409, "owner"},
      {:put, "/account_access/#{billing}/users/#{user().id}", %{}, 422, "not_a_member"},
      {:put, "/account_access/#{billing}/users/nope", %{}, 422, "not_a_member"},
      {:get, "/accounts/nope/access", %{}, 400, "Owner required"},
      {:put, "/account_access_groups/team", %{label: "X", tags: ["billing"]}, 404, "Not found"},
      {:delete, "/account_access_groups/team", %{}, 404, "Not found"}
    ]
    |> Enum.each(fn {method, path, body, status, message} ->
      assert {path, owner |> call(method, path, body) |> error(status)} == {path, message}
    end)
  end

  test "a body naming another account's access changes nothing", %{account: account} do
    other = account(user(), "Other")
    theirs = offer(other, tag: "reports")
    admin = admin(account)
    body = %{account_id: other.id, tag_ids: ["reports"], id: other.id}
    admin |> call(:post, "/accounts/#{account.id}/access", body) |> data(201)
    assert length(Offers.describe(other).access) == 2

    mine = offer(account, tag: "billing")
    body = %{id: theirs.id, members: true, account_id: other.id, tag_id: "account_admin"}
    admin |> call(:patch, "/account_access/#{mine.id}", body) |> data()
    assert %{members: false} = Repo.get!(AccountAccess, theirs.id)

    assert %{members: true, tag_id: "billing", account_id: id} =
             Repo.get!(AccountAccess, mine.id)

    assert id == account.id
  end
end
`;

const require_access_through_test = ({
  AppNameCamel,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.Plugs.RequireAccessThroughTest do
  @moduledoc "Every form of the plug's declaration, and every place an owner can be read from."
  use ${ApiNameCamel}.ConnCase, async: false

  import ${ApiNameCamel}.AuthTestHelpers

  alias Ecto.Adapters.SQL.Sandbox

  alias ${ApiNameCamel}.Accounts
  alias ${ApiNameCamel}.Accounts.{AccessGroup, AccountMember, UserAccountAccess}
  alias ${ApiNameCamel}.Accounts.AccountGroups
  alias ${ApiNameCamel}.Plugs.RequireAccess

  alias ${AppNameCamel}.AuthRepo, as: Repo

  @missing "601d74e4-a8d3-4b6e-8365-eddb4c893327"

  setup do
    :ok = Sandbox.checkout(Repo)
    ${ApiNameCamel}.IthibatiHelpers.claim_instance!()
    Enum.each(["app_tag", "app_inside"], &tag(&1, :app))
    Enum.each(["tag", "inside"], &tag(&1, :account))
    group("app_group", :app, ["app_inside"])
    group("group", :account, ["inside"])
    owner = user()
    mine = account(owner, "Mine")
    other = account(owner, "Other")
    user = member(mine)

    {:ok,
     user: user,
     mine: mine,
     other: other,
     colleague: member(mine),
     stranger: member(other)}
  end

  defp run(user, requirements, params \\\\ %{}, assigns \\\\ %{}) do
    %{build_conn() | params: params}
    |> Phoenix.Controller.put_format("json")
    |> Map.update!(:assigns, &Map.merge(&1, Map.put(assigns, :current_user, user)))
    |> RequireAccess.call(RequireAccess.init(requirements))
  end

  defp answer(%{halted: true, status: status}), do: status
  defp answer(%{halted: false}), do: :passes

  defp row(account, user),
    do: Repo.get_by!(AccountMember, account_id: account.id, user_id: user.id).id

  describe "the 16 forms" do
    @names %{
      plain: &__MODULE__.plain/2,
      tag: &__MODULE__.tag_only/2,
      group: &__MODULE__.group_only/2,
      several: &__MODULE__.several/2
    }
    @throughs %{
      app: [],
      account: [through: [account: :account_id]],
      member: [through: [member: :user_id]],
      both: [through: [account: :account_id, member: :user_id]]
    }

    def plain(tag, group), do: [tag, group]
    def tag_only(tag, _group), do: [tag: tag]
    def group_only(_tag, group), do: [group: group]
    def several(tag, group), do: [tag: tag, group: group]

    test "against every kind of access", context do
      %{user: user, mine: mine, colleague: colleague} = context
      params = %{"account_id" => mine.id, "user_id" => colleague.id}

      results =
        for {form, names} <- @names,
            {owner, through} <- @throughs,
            scope <- [:app, :account],
            held <- [:nothing, :tag, :group],
            members <- [true, false] do
          [tag, group] = if scope == :app, do: ["app_tag", "app_group"], else: ["tag", "group"]
          undo = give(scope, held, user, mine, members)
          got = user |> run(names.(tag, group) ++ through, params) |> answer()
          undo.()

          named? = held != :nothing and (form in [:plain, :several] or form == held)
          counts? = scope == :app or owner == :account or (owner in [:member, :both] and members)
          expected = if named? and counts?, do: :passes, else: 403
          {got, expected, {form, owner, scope, held, members}}
        end

      assert length(results) == 192
      assert [] == for({got, want, mix} <- results, got != want, do: {mix, got, want})
    end

    defp give(_scope, :nothing, _user, _account, _members), do: fn -> :ok end

    defp give(:app, :tag, user, _account, _members) do
      {:ok, grant} = Accounts.grant_access(user, "app_tag")
      fn -> Repo.delete!(grant) end
    end

    defp give(:app, :group, user, _account, _members) do
      {:ok, grant} = Accounts.grant_access(user, "app_inside", group: "app_group")
      fn -> Repo.delete!(grant) end
    end

    defp give(:account, kind, user, account, members) do
      offer = offer(account, [{kind, to_string(kind)}, members: members])
      hold(offer, user)
      fn -> Repo.delete!(offer) end
    end
  end

  test "lists of tags and groups, atoms, and a tag inside a group", context do
    %{user: user, mine: mine} = context
    mine |> offer(group: "group") |> hold(user)
    params = %{"account_id" => mine.id}

    Enum.each(
      [[tags: ["tag", "inside"]], [groups: [:group]], [tags: [:tag], groups: ["group"]], [:inside]],
      fn names ->
        assert user |> run(names ++ [through: [account: :account_id]], params) |> answer() ==
                 :passes
      end
    )

    assert user |> run([tag: "tag", through: [account: :account_id]], params) |> answer() == 403
  end

  describe "where the owner is found" do
    @accounts %{
      none: nil,
      row: {AccountMember, :account_id},
      related: {AccountMember, [:account, :id]},
      param: :account_id,
      current: :current,
      list: :list
    }
    @members %{
      none: nil,
      row: {AccountMember, :user_id},
      related: {AccountMember, [:user, :id]},
      param: :user_id,
      list: :list
    }

    test "every pair of sources, for data in reach and out of it", context do
      %{user: user, mine: mine, other: other, colleague: colleague, stranger: stranger} = context
      mine |> offer(tag: "tag", members: true) |> hold(user)

      results =
        for {a, account} <- @accounts, {m, member} <- @members, {a, m} != {:none, :none} do
          sources = Enum.filter([account: account, member: member], &elem(&1, 1))

          [inside, outside] =
            Enum.map([{mine, colleague}, {other, stranger}], fn {account, person} ->
              run(
                user,
                [tag: "tag", through: [repo: Repo] ++ sources],
                %{
                  "id" => row(account, person),
                  "account_id" => account.id,
                  "user_id" => person.id
                },
                %{current_account_id: account.id}
              )
            end)

          by_row? = a in [:row, :related] or m in [:row, :related]
          only_lists? = a in [:none, :list] and m in [:none, :list]

          refused =
            case {only_lists?, by_row?} do
              {true, _} -> :passes
              {false, true} -> 404
              {false, false} -> 403
            end

          assert Map.has_key?(inside.assigns, :access) == :list in [a, m]
          {{answer(inside), answer(outside)}, {:passes, refused}, {a, m}}
        end

      assert length(results) == 29
      assert [] == for({got, want, mix} <- results, got != want, do: {mix, got, want})
    end

    test "a list says what to filter by", context do
      %{user: user, mine: mine, colleague: colleague} = context
      requirements = fn through -> [tag: "tag", through: through] end
      assert user |> run(requirements.(account: :list)) |> answer() == 403

      offer = offer(mine, tag: "tag")
      hold(offer, user)
      conn = run(user, requirements.(account: :list))
      assert conn.assigns.access == %{accounts: [mine.id], members: [], pairs: [{mine.id, nil}]}

      conn = run(user, requirements.(account: :list, member: :list))
      assert conn.assigns.access.pairs == [{mine.id, user.id}]

      offer |> Ecto.Changeset.change(members: true) |> Repo.update!()
      conn = run(user, requirements.(member: :list))

      assert Enum.sort(conn.assigns.access.members) ==
               Enum.sort([mine.owner_id, user.id, colleague.id])

      {:ok, _} = Accounts.grant_access(user, "app_tag")
      assert run(user, tag: "app_tag", through: [account: :list]).assigns.access == :all
    end

    test "an app tag named by the route passes for any owner", %{user: user, other: other} do
      {:ok, _} = Accounts.grant_access(user, "app_tag")
      through = [through: [account: :account_id]]
      params = %{"account_id" => other.id}
      assert user |> run(["app_tag", "tag"] ++ through, params) |> answer() == :passes
      assert user |> run(["tag"] ++ through, params) |> answer() == 403
    end

    test "two relations away, under another id name", %{user: user, mine: mine, other: other} do
      held = mine |> offer(tag: "tag") |> hold(user)
      theirs = other |> offer(tag: "tag") |> hold(user)

      requirements = [
        tag: "tag",
        through: [
          account: {UserAccountAccess, [:account_access, :account, :id]},
          id: :held_id,
          repo: Repo
        ]
      ]

      assert user |> run(requirements, %{"held_id" => held.id}) |> answer() == :passes
      assert user |> run(requirements, %{"held_id" => theirs.id}) |> answer() == 404
      assert user |> run(requirements, %{"id" => held.id}) |> answer() == 400
    end
  end

  describe "requests that try to get around it" do
    setup context do
      context.mine |> offer(tag: "tag", members: true) |> hold(context.user)

      {:ok,
       rows: [tag: "tag", through: [account: {AccountMember, :account_id}, repo: Repo]],
       good: row(context.mine, context.colleague),
       good2: row(context.mine, context.user),
       bad: row(context.other, context.stranger)}
    end

    test "every row named must be in reach", context do
      %{user: user, rows: rows, good: good, good2: good2, bad: bad} = context

      [
        {%{"id" => good}, :passes},
        {%{"id" => bad}, 404},
        {%{"id" => @missing}, 404},
        {%{"_json" => [%{"id" => good}, %{"id" => good2}]}, :passes},
        {%{"_json" => [good, good]}, :passes},
        {%{"_json" => [%{"id" => good}, %{"id" => bad}]}, 404},
        {%{"_json" => [good, @missing]}, 404},
        {%{"id" => good, "_json" => [%{"id" => bad}]}, 404},
        {%{"id" => good, "_json" => [bad]}, 404},
        {%{"id" => [good, bad]}, 404},
        {[%{"id" => good}, %{"id" => bad}], 404},
        {[good, good2], :passes},
        {%{"id" => good, "account_id" => context.mine.id}, :passes},
        {%{"id" => bad, "account_id" => context.mine.id}, 404}
      ]
      |> Enum.each(fn {params, expected} ->
        assert {params, user |> run(rows, params) |> answer()} == {params, expected}
      end)
    end

    test "missing and malformed ids are 400", %{user: user, rows: rows, good: good} do
      Enum.each(
        [
          %{},
          [],
          %{"_json" => []},
          %{"id" => "nope"},
          %{"id" => nil},
          %{"id" => %{"a" => 1}},
          %{"id" => [good, nil]},
          %{"_json" => [good, "nope"]}
        ],
        &assert({&1, user |> run(rows, &1) |> answer()} == {&1, 400})
      )

      Enum.each([%{}, %{"account_id" => "x"}, %{"account_id" => [good]}, []], fn params ->
        assert user |> run([tag: "tag", through: [account: :account_id]], params) |> answer() ==
                 400
      end)

      assert user |> run(tag: "tag", through: [account: :current]) |> answer() == 400
    end

    test "a row without an owner belongs to nobody", %{user: user, mine: mine} do
      shared = Repo.get!(AccessGroup, "group")
      {:ok, own} = AccountGroups.create(mine, "Own", ["tag"], by())
      requirements = [tag: "tag", through: [account: {AccessGroup, :account_id}, repo: Repo]]
      assert user |> run(requirements, %{"id" => shared.name}) |> answer() == 404
      assert user |> run(requirements, %{"id" => own.name}) |> answer() == :passes
    end

    test "a member pair must fit together", context do
      %{user: user, mine: mine, stranger: stranger, colleague: colleague} = context
      both = [tag: "tag", through: [account: :account_id, member: :user_id]]
      params = &%{"account_id" => mine.id, "user_id" => &1.id}
      assert user |> run(both, params.(colleague)) |> answer() == :passes
      assert user |> run(both, params.(stranger)) |> answer() == 403
    end

    test "signed out is 401 before anything is read", %{rows: rows, good: good} do
      assert nil |> run(rows, %{"id" => good}) |> answer() == 401
    end
  end

  test "refuses a wrong declaration when the route compiles" do
    Enum.each(
      [
        [through: [account: :account_id]],
        ["x", through: []],
        ["x", through: nil],
        ["x", through: [id: "id"]],
        ["x", through: [member: :current]],
        ["x", through: [account: nil]],
        ["x", through: [account: {AccountMember, []}]],
        ["x", through: [acount: :account_id, member: :user_id]],
        ["x", through: [account: {AccountMember, :account_id}, member: {AccessGroup, :name}]],
        ["x", through: [account: :a], through: [member: :b]],
        ["x", account_param: "account_id"]
      ],
      &assert_raise(ArgumentError, fn -> RequireAccess.init(&1) end)
    )
  end
end
`;

const api_spec_test = ({
  AppNameCamel: _AppNameCamel,
  AppNameSnake,
  ApiNameCamel,
  ApiNameSnake,
}: ApiAppData) => `defmodule ${ApiNameCamel}.ApiSpecTest do
  @moduledoc "The committed openapi.json is current: run mix swagger.update after a route change."
  use ExUnit.Case, async: true

  test "every API route is in the spec, with the answers its controller declares" do
    paths = spec()["paths"]

    for %{path: "/api" <> _ = path, verb: verb, plug: plug, plug_opts: action} <-
          ${ApiNameCamel}.Router.__routes__() do
      operation = paths[String.replace(path, ~r{:([^/]+)}, "{\\\\1}")][to_string(verb)]

      assert operation, "#{verb} #{path} is not in openapi.json: run mix swagger.update"
      assert declared(plug, action) -- Map.keys(operation["responses"]) == []
    end
  end

  defp declared(plug, action) do
    case Code.ensure_loaded?(plug) and function_exported?(plug, :__openapi__, 0) do
      true -> plug.__openapi__() |> get_in([action, :responses]) |> statuses()
      false -> []
    end
  end

  defp statuses(nil), do: []
  defp statuses(responses), do: responses |> Map.keys() |> Enum.map(&to_string/1)

  defp spec do
    :${AppNameSnake}_${ApiNameSnake}
    |> Application.app_dir(ImmSpecNSwag.spec_path())
    |> File.read!()
    |> Jason.decode!()
  end
end
`;

const auth_test_helpers = ({
  AppNameCamel,
  AppNameSnake,
  ApiNameCamel,
  ApiNameSnake,
}: ApiAppData) => `defmodule ${ApiNameCamel}.AuthTestHelpers do
  @moduledoc """
  Users, accounts, access offers, signed-in API conns and password sign-ins for auth tests.

  ## Examples

      import ${ApiNameCamel}.AuthTestHelpers
      owner = user()
      account = account(owner, "Acme")
      offer = offer(account, tag: "reports", applies_to: :subaccounts)
      hold(offer, member(account))
      owner |> api() |> get("/api/users/security")
      log_in(owner.email, password(), {10, 0, 0, 1})
  """
  import Phoenix.ConnTest
  import Plug.Conn

  alias ${ApiNameCamel}.Accounts
  alias Phoenix.LiveViewTest

  alias ${AppNameCamel}.AuthRepo, as: Repo

  alias ${ApiNameCamel}.Accounts.{
    AccessGroup,
    AccessTag,
    Account,
    AccountAccess,
    GroupTag,
    Offers,
    User,
    UserAccountAccess
  }

  alias Ithibati.Identity.Sessions

  @endpoint ${ApiNameCamel}.Endpoint
  @password "correct horse battery"

  @doc "The password every test user has."
  def password, do: @password

  @doc "An email no other test uses."
  def unique_email(prefix \\\\ "user"),
    do: "#{prefix}#{System.unique_integer([:positive])}@example.com"

  @doc "Registers a user with password/0."
  def user(prefix \\\\ "user") do
    {:ok, user} = Accounts.register_user(%{email: unique_email(prefix), password: @password})
    user
  end

  @doc "A user with the app-wide admin tag."
  def app_admin do
    admin = user("admin")
    {:ok, _grant} = Accounts.grant_access(admin, "admin")
    admin
  end

  @doc "The conn with the user's browser session."
  def browser(conn, user),
    do: init_test_session(conn, user_token: Accounts.generate_user_session_token(user))

  @doc "Marks the user's email confirmed."
  def confirmed(user),
    do: user |> Ecto.Changeset.change(confirmed_at: DateTime.utc_now(:second)) |> Repo.update!()

  @doc "A conn signed in as the user with a bearer session token."
  def api(user) do
    token = user |> Sessions.generate_session_token() |> Base.url_encode64()
    put_req_header(build_conn(), "authorization", "Bearer " <> token)
  end

  @doc "The error message of a JSON response with the given status."
  def error(conn, status), do: json_response(conn, status)["error"]

  @doc "A password sign-in from the given IP."
  def log_in(email, password \\\\ @password, ip \\\\ {127, 0, 0, 1}),
    do: %{build_conn() | remote_ip: ip} |> post("/api/users/log_in", %{email: email, password: password})

  @doc "Has GitHub sign-in answer as the provider user 7 with this email, until the test ends."
  def stub_provider(email) do
    Application.put_env(:${AppNameSnake}_${ApiNameSnake}, :oauth, github: [client_id: "id", client_secret: "s"])
    defaults = Req.default_options()
    Req.default_options(plug: &provider(&1, email))

    ExUnit.Callbacks.on_exit(fn ->
      Application.delete_env(:${AppNameSnake}_${ApiNameSnake}, :oauth)
      Application.put_env(:req, :default_options, defaults)
    end)
  end

  defp provider(conn, email) do
    case conn.request_path do
      "/user" -> Req.Test.json(conn, %{id: 7, email: email})
      "/user/emails" -> Req.Test.json(conn, [%{email: email, primary: true, verified: true}])
      _token -> Req.Test.json(conn, %{access_token: "t"})
    end
  end

  @doc "Comes back from the provider's page, as the browser that went there."
  def provider_sign_in(params, conn \\\\ build_conn()) do
    state = "state-#{System.unique_integer([:positive])}"
    {:ok, _} = Accounts.create_oauth_state(:github, state)
    get(conn, "/oauth/github/callback", Map.merge(params, %{code: "c", state: state}))
  end

  @doc "An account created by the owner through Accounts, below parent when given."
  def account(owner, name, parent \\\\ nil) do
    {:ok, account} =
      Accounts.create_account(owner, %{name: name, parent_account_id: parent && parent.id})

    account
  end

  @doc "An account row inserted directly, skipping Accounts' checks; attrs override the defaults."
  def insert_account(owner, parent \\\\ nil, attrs \\\\ %{}),
    do:
      %Account{}
      |> Account.changeset(
        Map.merge(
          %{
            name: "Account #{System.unique_integer([:positive])}",
            owner_id: owner.id,
            parent_account_id: parent && parent.id
          },
          attrs
        )
      )
      |> Repo.insert!()

  @doc "Who makes a change and why, for functions that log one: a new user, unless given one."
  def by, do: by([])
  def by(%User{} = user), do: by(user, [])
  def by(opts) when is_list(opts), do: by(user(), opts)
  def by(user, opts), do: Keyword.merge([by: user, reason: "For a test"], opts)

  @doc "Gives a reason in the Admin page's form, which a click on a change opened, and confirms."
  def give_reason(_opened, view, reason \\\\ "For a test"),
    do:
      view
      |> LiveViewTest.element("#admin-reason")
      |> LiveViewTest.render_submit(%{reason: reason})

  @doc "Adds a new user, or the given one, as a member of the account."
  def member(account), do: member(account, user())

  def member(account, user) do
    {:ok, _} = Accounts.add_account_member(account, user, by())
    user
  end

  @doc "A new member who holds the account's account_admin offer."
  def admin(account) do
    user = member(account)

    {:ok, _} =
      AccountAccess
      |> Repo.get_by!(account_id: account.id, tag_id: "account_admin")
      |> Offers.give(user, by())

    user
  end

  @doc "An access tag of the given scope. A tag the app already has takes that scope."
  def tag(name, scope) do
    Repo.insert!(%AccessTag{name: name, scope: scope},
      on_conflict: [set: [scope: scope]],
      conflict_target: :name
    )
  end

  @doc "An access group of the given scope holding the tags."
  def group(name, scope, tags) do
    group = Repo.insert!(%AccessGroup{name: name, scope: scope})
    Enum.each(tags, &Repo.insert!(%GroupTag{group_id: name, tag_id: &1, scope: scope}))
    group
  end

  @doc "An offer of a tag or a group on the account."
  def offer(account, opts) do
    Repo.insert!(%AccountAccess{
      account_id: account.id,
      tag_id: opts[:tag],
      group_id: opts[:group],
      applies_to: opts[:applies_to] || :account,
      members: opts[:members] || false
    })
  end

  @doc "Gives the user the offer, until expires_at when given."
  def hold(offer, user, opts \\\\ []),
    do:
      Repo.insert!(%UserAccountAccess{
        user_id: user.id,
        account_access_id: offer.id,
        expires_at: opts[:expires_at]
      })

  @doc "A minute ago, to the second."
  def past, do: DateTime.utc_now() |> DateTime.add(-60, :second) |> DateTime.truncate(:second)
end
`;

/** Writes every file of this part of auth */
const add_auth_account_access_tests = (appData: ApiAppData) => {
  const { AuthTestDir, AuthAppDir } = appData;

  return generateFiles(
    [
      [AuthTestDir, "account_access_test.exs", account_access_test(appData)],
      [AuthTestDir, "account_access_api_test.exs", account_access_api_test(appData)],
      [
        join(AuthTestDir, "plugs"),
        "require_access_through_test.exs",
        require_access_through_test(appData),
      ],
      [AuthTestDir, "api_spec_test.exs", api_spec_test(appData)],
      [join(AuthAppDir, "test/support"), "auth_test_helpers.ex", auth_test_helpers(appData)],
    ],
    "add_auth_account_access_tests",
  );
};

export { add_auth_account_access_tests };
