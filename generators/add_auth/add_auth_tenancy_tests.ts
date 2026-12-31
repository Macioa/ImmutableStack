/**
 * Writes the tests for nested accounts, roles, account-limited grants, the accounts API and the tenancy migrations.
 *
 * @module generators/add_auth/add_auth_tenancy_tests
 * @example
 * ```ts
 * import { add_auth_accounts_api_test } from "@/generators/add_auth/add_auth_tenancy_tests";
 * await add_auth_accounts_api_test(apiAppData);
 * ```
 */
import { join } from "@/utils/path";
import { generateFile } from "..";
import { ApiAppData } from "../add_api";

/** The /api/accounts endpoints, as each role */
const add_auth_accounts_api_test = async ({
  AppDir,
  AppNameSnake,
  AppNameCamel,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) => {
  const dir = join(AppDir, `${AppNameSnake}_${ApiNameSnake}/test/${AppNameSnake}_${ApiNameSnake}`),
    content = `defmodule ${ApiNameCamel}.AccountsApiTest do
  use ${ApiNameCamel}.ConnCase, async: false

  import ${ApiNameCamel}.AuthTestHelpers

  alias Ecto.Adapters.SQL.Sandbox

  alias ${ApiNameCamel}.Accounts

  alias ${AppNameCamel}.AuthRepo, as: Repo

  @account_keys ~w(admin depth id inherited inserted_at name owner_id parent_account_id role updated_at)

  setup do
    :ok = Sandbox.checkout(Repo)
    ${ApiNameCamel}.IthibatiHelpers.claim_instance!()
    owner = user()
    a = account(owner, "A")
    b = account(owner, "B", a)
    {:ok, owner: owner, a: a, b: b, c: account(owner, "C", b)}
  end



  defp call(user, method, path, body \\\\ %{}) do
    body = Map.put_new(body, :reason, "For a test")
    user |> api() |> dispatch(${ApiNameCamel}.Endpoint, method, "/api/accounts#{path}", body)
  end


  test "a signed-out request gets 401" do
    assert build_conn() |> get("/api/accounts") |> json_response(401)
  end

  test "lists and creates accounts", %{owner: owner, a: a} do
    %{"data" => accounts} = owner |> call(:get, "") |> json_response(200)
    assert ["A", "B", "C"] = accounts |> Enum.map(& &1["name"]) |> Enum.reject(&(&1 =~ "user"))
    assert accounts |> hd() |> Map.keys() |> Enum.sort() == @account_keys

    assert %{"data" => %{"depth" => 1, "role" => "owner", "inherited" => false}} =
             owner
             |> call(:post, "", %{name: "X", parent_account_id: a.id})
             |> json_response(201)

    assert %{"errors" => %{"name" => _}} =
             owner |> call(:post, "", %{name: ""}) |> json_response(422)

    assert a
           |> member()
           |> call(:post, "", %{name: "X", parent_account_id: a.id})
           |> error(403) == "Forbidden"
  end

  test "an owner_id in the body is ignored", %{owner: owner} do
    other = user()

    %{"data" => %{"id" => id}} =
      owner |> call(:post, "", %{name: "X", owner_id: other.id}) |> json_response(201)

    assert Accounts.get_account(owner, id).owner_id == owner.id
  end

  test "creating too deep", %{owner: owner} do
    tenth = Enum.reduce(1..10, nil, &account(owner, "#{&1}", &2))

    assert owner
           |> call(:post, "", %{name: "11", parent_account_id: tenth.id})
           |> error(422) == "too_deep"

    assert owner
           |> call(:put, "/#{account(owner, "top").id}/parent", %{parent_account_id: tenth.id})
           |> error(422) == "too_deep"
  end

  test "a non-member gets 404 on every account route", %{owner: owner, a: a} do
    stranger = user()

    [
      {:put, "", %{name: "X"}},
      {:delete, "", %{}},
      {:put, "/parent", %{parent_account_id: nil}},
      {:put, "/owner", %{user_id: owner.id}},
      {:get, "/members", %{}},
      {:post, "/members", %{email: owner.email}},
      {:delete, "/members/#{owner.id}", %{}}
    ]
    |> Enum.each(fn {method, path, body} ->
      assert stranger |> call(method, "/#{a.id}#{path}", body) |> error(404) == "Not found"
      assert stranger |> call(method, "/nope#{path}", body) |> error(404) == "Not found"
    end)
  end

  test "a plain member gets 403 on changes but may list members", %{owner: owner, a: a} do
    plain = member(a)

    [
      {:put, "", %{name: "X"}},
      {:delete, "", %{}},
      {:put, "/parent", %{parent_account_id: nil}},
      {:put, "/owner", %{user_id: owner.id}},
      {:post, "/members", %{email: owner.email}},
      {:delete, "/members/#{owner.id}", %{}}
    ]
    |> Enum.each(fn {method, path, body} ->
      assert plain |> call(method, "/#{a.id}#{path}", body) |> error(403) == "Forbidden"
    end)

    assert plain |> call(:get, "/#{a.id}/members") |> json_response(200)
  end

  test "an admin cannot delete or transfer", %{a: a} do
    admin = admin(a)
    assert admin |> call(:delete, "/#{a.id}") |> error(403) == "Forbidden"

    assert admin |> call(:put, "/#{a.id}/owner", %{user_id: admin.id}) |> error(403) ==
             "Forbidden"
  end

  test "renames", %{a: a} do
    admin = admin(a)

    assert %{"data" => %{"name" => "New"}} =
             admin |> call(:put, "/#{a.id}", %{name: "New"}) |> json_response(200)

    assert %{"errors" => _} =
             admin
             |> call(:put, "/#{a.id}", %{name: String.duplicate("x", 121)})
             |> json_response(422)
  end

  test "deletes", %{owner: owner, a: a, c: c} do
    assert owner |> call(:delete, "/#{a.id}") |> error(409) == "has_children"
    assert owner |> call(:delete, "/#{c.id}") |> response(204)

    single = user()
    [%{id: only}] = Accounts.list_accounts(single)
    assert single |> call(:delete, "/#{only}") |> error(409) == "last_account"
  end

  test "moves", %{owner: owner, a: a, b: b, c: c} do
    path = "/#{a.id}/parent"
    assert owner |> call(:put, path, %{parent_account_id: c.id}) |> error(422) == "cycle"

    assert %{"data" => %{"parent_account_id" => nil, "depth" => 0}} =
             owner
             |> call(:put, "/#{c.id}/parent", %{parent_account_id: nil})
             |> json_response(200)

    admin = admin(b)
    {:ok, top} = Accounts.create_account(owner, %{name: "Not theirs"})
    path = "/#{b.id}/parent"
    assert admin |> call(:put, path, %{parent_account_id: top.id}) |> error(403) == "Forbidden"
    assert admin |> call(:put, path, %{parent_account_id: "nope"}) |> error(403) == "Forbidden"
  end

  test "transfers ownership", %{owner: owner, a: a} do
    path = "/#{a.id}/owner"
    assert owner |> call(:put, path, %{user_id: user().id}) |> error(422) == "not_a_member"
    assert owner |> call(:put, path, %{user_id: "nope"}) |> error(422) == "not_a_member"

    assert %{"data" => %{"role" => "member", "admin" => true}} =
             owner
             |> call(:put, path, %{user_id: member(a).id})
             |> json_response(200)
  end

  test "adds and removes members", %{owner: owner, a: a, c: c} do
    path = "/#{a.id}/members"
    other = user()

    assert %{
             "data" => %{
               "user_id" => id,
               "role" => "member",
               "admin" => false,
               "inherited" => false,
               "from_account_id" => nil
             }
           } =
             owner
             |> call(:post, path, %{email: other.email, role: "owner"})
             |> json_response(201)

    assert id == other.id
    assert owner |> call(:post, path, %{email: other.email}) |> error(409) == "already_member"
    assert owner |> call(:post, path, %{email: "no@no.no"}) |> error(404) == "User not found"
    assert owner |> call(:post, path, %{}) |> error(404) == "User not found"

    inherited = "/#{c.id}/members/#{id}"
    assert owner |> call(:delete, inherited) |> error(409) == "inherited"
    assert owner |> call(:delete, "#{path}/#{owner.id}") |> error(409) == "owner"
    assert owner |> call(:delete, "#{path}/#{id}") |> response(204)
  end

  test "a grandchild lists the top account's members as inherited", %{owner: owner, a: a, c: c} do
    top = member(a)
    %{"data" => members} = owner |> call(:get, "/#{c.id}/members") |> json_response(200)

    assert %{"inherited" => false} = Enum.find(members, &(&1["user_id"] == owner.id))

    assert %{"inherited" => true, "from_account_id" => from} =
             Enum.find(members, &(&1["user_id"] == top.id))

    assert from == a.id
    assert length(members) == 2
  end

  test "sign-in and settings carry the accounts", %{owner: owner} do
    signed_in =
      build_conn()
      |> post("/api/users/log_in", %{email: owner.email, password: password()})
      |> json_response(200)

    settings = owner |> api() |> get("/api/users/settings") |> json_response(200)

    Enum.each([signed_in, settings], fn %{"data" => %{"accounts" => accounts}} ->
      assert length(accounts) == 4
      assert accounts |> hd() |> Map.keys() |> Enum.sort() == @account_keys
      assert Enum.all?(accounts, &(&1["owner_id"] && &1["inserted_at"] && &1["updated_at"]))
    end)
  end
end
`;

  return generateFile(
    { dir, filename: "accounts_api_test.exs", content },
    "add_auth_accounts_api_test",
  );
};

/** Roles, limits and grants in nested accounts, token claims and sockets */
const add_auth_accounts_tenancy_test = async ({
  AppDir,
  AppNameSnake,
  AppNameCamel,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) => {
  const dir = join(AppDir, `${AppNameSnake}_${ApiNameSnake}/test/${AppNameSnake}_${ApiNameSnake}`),
    content = `defmodule ${ApiNameCamel}.AccountsTenancyTest do
  use ${ApiNameCamel}.ConnCase, async: false

  import ${ApiNameCamel}.AuthTestHelpers

  import Ecto.Query

  alias Ecto.Adapters.SQL.Sandbox
  alias Ithibati.Identity.Sessions

  alias ${ApiNameCamel}.Accounts
  alias ${ApiNameCamel}.Accounts.{AccessGroup, AccessTag, Account, GroupTag, Invitation, OAuthAccounts, UserAccess}
  alias ${ApiNameCamel}.Accounts.ApiToken
  alias ${ApiNameCamel}.Passkeys

  alias ${AppNameCamel}.AuthRepo, as: Repo

  setup do
    :ok = Sandbox.checkout(Repo)
    ${ApiNameCamel}.IthibatiHelpers.claim_instance!()
    Enum.each(
      ["reports", "billing"],
      &Repo.insert!(%AccessTag{name: &1}, on_conflict: :nothing)
    )
    Repo.insert!(%AccessGroup{name: "admins"})
    Repo.insert!(%GroupTag{group_id: "admins", tag_id: "billing"})

    user = user()
    a = account(user, "A")
    b = account(user, "B", a)
    {:ok, user: user, a: a, b: b, c: account(user, "C", b)}
  end



  defp grants(user),
    do: Repo.aggregate(from(ua in UserAccess, where: ua.user_id == ^user.id), :count)

  defp put_config_for_this_test(key, value) do
    previous = Application.get_env(:${AppNameSnake}, key)
    Application.put_env(:${AppNameSnake}, key, value)
    on_exit(fn -> Application.put_env(:${AppNameSnake}, key, previous) end)
  end


  describe "grants" do
    test "the same grant is stored once and revoked once", %{user: user} do
      {:ok, first} = Accounts.grant_access(user, "reports", reason: "first")
      {:ok, second} = Accounts.grant_access(user, "reports", reason: "second")
      assert second.id == first.id
      assert second.reason == "first"
      assert grants(user) == 1
      assert {:ok, 1} = Accounts.revoke_access(user, "reports")
      assert grants(user) == 0
    end

    test "direct and group grants of one tag are separate", %{user: user} do
      {:ok, _} = Accounts.grant_access(user, "billing")
      {:ok, _} = Accounts.grant_access(user, "billing", group: "admins")
      {:ok, _} = Accounts.grant_access(user, "billing", group: "admins")
      assert grants(user) == 2
      assert {:ok, 1} = Accounts.revoke_access(user, "billing")
      assert grants(user) == 1
    end

    test "deleting an access group deletes its grants", %{user: user} do
      {:ok, _} = Accounts.grant_access(user, "billing", group: "admins")
      Repo.delete!(%AccessGroup{name: "admins"})
      assert grants(user) == 0
    end

    test "a grant records who made it and why", %{user: user} do
      granter = user()
      {:ok, grant} = Accounts.grant_access(user, "reports", granted_by: granter, reason: "audit")
      assert grant.granted_by == granter.id
      assert grant.reason == "audit"
      too_long = String.duplicate("x", 501)
      assert {:error, _} = Accounts.grant_access(user, "billing", reason: too_long)
    end
  end

  describe "membership" do
    test "a member is added once", %{a: a} do
      other = user()
      assert {:ok, _} = Accounts.add_account_member(a, other, by())
      assert {:error, :already_member} = Accounts.add_account_member(a, other, by())
      assert {:error, %Ecto.Changeset{}} = Accounts.add_account_member(a, user(), by(role: "admin"))
    end

    test "removing a member keeps app-wide grants", %{a: a} do
      other = user()
      {:ok, _} = Accounts.add_account_member(a, other, by())
      {:ok, _} = Accounts.grant_access(other, "reports")
      assert {:ok, 1} = Accounts.remove_account_member(a, other, by())
      refute Accounts.direct_member?(a.id, other)
      assert grants(other) == 1
    end

    test "the owner cannot be removed", %{user: user, a: a} do
      assert {:error, :owner} = Accounts.remove_account_member(a, user, by())
    end
  end

  describe "tree" do
    test "walks down and up", %{a: a, b: b, c: c} do
      assert Enum.sort(Accounts.descendant_ids(a.id)) == Enum.sort([b.id, c.id])
      assert Accounts.ancestor_ids(c.id) == [b.id, a.id]
    end

    test "roles flow down, never up", %{a: a, b: b, c: c} do
      other = user()
      {:ok, _} = Accounts.add_account_member(b, other, by())
      assert Accounts.effective_role(other, b.id) == "member"
      assert Accounts.effective_role(other, c.id) == "member"
      assert Accounts.effective_role(other, a.id) == nil
    end

    test "the nearest role wins", %{a: a, b: b, c: c} do
      other = user()
      {:ok, _} = Accounts.add_account_member(a, other, by(role: "member"))
      {:ok, _} = Accounts.add_account_member(c, other, by(role: "owner"))
      assert Accounts.effective_role(other, c.id) == "owner"
      assert Accounts.effective_role(other, b.id) == "member"
    end

    test "stops at account_max_depth", %{user: user, a: a, b: b, c: c} do
      account(user, "D", c)
      put_config_for_this_test(:account_max_depth, 2)
      assert Enum.sort(Accounts.descendant_ids(a.id)) == Enum.sort([b.id, c.id])
    end
  end

  describe "accounts" do
    test "a plain member of the parent cannot create beneath it", %{a: a} do
      other = user()
      {:ok, _} = Accounts.add_account_member(a, other, by())
      attrs = %{name: "X", parent_account_id: a.id}
      assert {:error, :forbidden} = Accounts.create_account(other, attrs)
      assert {:error, :forbidden} = Accounts.create_account(other, %{attrs | parent_account_id: "x"})
    end

    test "the eleventh level is too deep", %{user: user} do
      tenth = Enum.reduce(1..10, nil, &account(user, "level #{&1}", &2))

      assert {:error, :too_deep} =
               Accounts.create_account(user, %{name: "11", parent_account_id: tenth.id})

      assert {:error, :too_deep} = Accounts.move_account(account(user, "top"), tenth.id, by())
    end

    test "moving counts the levels beneath the account", %{user: user, a: a} do
      put_config_for_this_test(:account_max_depth, 4)
      top = account(user, "top")
      assert {:ok, _} = Accounts.move_account(a, top.id, by())
      over = account(user, "over")
      assert {:error, :too_deep} = Accounts.move_account(top, over.id, by())
    end

    test "an account cannot move beneath itself", %{a: a, c: c} do
      assert {:error, :cycle} = Accounts.move_account(a, c.id, by())
      assert {:error, :cycle} = Accounts.move_account(a, a.id, by())
      assert {:ok, %{parent_account_id: nil}} = Accounts.move_account(c, nil, by())
      refute Account.changeset(a, %{parent_account_id: a.id}).valid?
    end

    test "names are 1 to 120 characters", %{user: user, a: a} do
      assert {:error, _} = Accounts.create_account(user, %{name: ""})
      assert {:error, _} = Accounts.rename_account(a, String.duplicate("x", 121), by())
      assert {:ok, %{name: "New"}} = Accounts.rename_account(a, "New", by())
    end

    test "an account with children stays", %{a: a, c: c} do
      assert {:error, :has_children} = Accounts.delete_account(a, by())
      assert {:ok, _} = Accounts.delete_account(c, by())
    end

    test "lists direct and inherited accounts", %{a: a} do
      other = user()
      {:ok, _} = Accounts.add_account_member(a, other, by(role: "owner"))

      assert [{"A", 0, false}, {"B", 1, true}, {"C", 2, true}] =
               other
               |> Accounts.list_accounts()
               |> Enum.reject(&(&1.name =~ "user"))
               |> Enum.map(&{&1.name, &1.depth, &1.inherited})
    end

    test "lists each account right before its own sub-accounts", %{user: user, a: a} do
      account(user, "D", account(user, "Aside", a))
      account(user, "Zed")

      names = for %{name: name} <- Accounts.list_accounts(user), not (name =~ "user"), do: name
      assert names == ["A", "Aside", "D", "B", "C", "Zed"]
    end

    test "get_account hides other accounts", %{user: user, a: a} do
      assert %Account{} = Accounts.get_account(user, a.id)
      assert Accounts.get_account(user(), a.id) == nil
      assert Accounts.get_account(user, "nope") == nil
    end

    test "transferring swaps the roles", %{user: user, a: a} do
      other = user()
      assert {:error, :not_a_member} = Accounts.transfer_account_ownership(a, other, by())
      {:ok, _} = Accounts.add_account_member(a, other, by())
      assert {:ok, %{owner_id: owner_id} = a} = Accounts.transfer_account_ownership(a, other, by())
      assert owner_id == other.id
      assert Accounts.effective_role(other, a.id) == "owner"
      assert Accounts.effective_role(user, a.id) == "member"

      assert {:ok, _} = Accounts.transfer_account_ownership(a, other, by())
      assert Accounts.effective_role(other, a.id) == "owner"
    end
  end

  describe "access" do
    test "an app-wide grant counts everywhere", %{user: user} do
      {:ok, _} = Accounts.grant_access(user, "reports")
      assert Accounts.user_has_access?(user, ["reports"], [])
    end

    test "an expired grant fails", %{user: user} do
      {:ok, _} = Accounts.grant_access(user, "reports", expires_at: past())
      refute Accounts.user_has_access?(user, ["reports"], [])
    end
  end

  describe "token claims" do
    test "carry unexpired app grants only", %{user: user} do
      {:ok, _} = Accounts.grant_access(user, "billing", expires_at: past())
      assert %{tags: [], groups: []} = Accounts.user_access(user)

      {:ok, _} = Accounts.grant_access(user, "billing", group: "admins")
      assert %{tags: ["billing"], groups: ["admins"]} = Accounts.user_access(user)
    end
  end

  describe "an owner with no member row" do
    test "still owns the account", %{user: user} do
      %{id: id} = Repo.insert!(%Account{name: "Direct", owner_id: user.id})
      assert Accounts.effective_role(user, id) == "owner"
      assert %{role: "owner", inherited: false} = user |> Accounts.list_accounts() |> Enum.find(&(&1.id == id))
    end
  end

  describe "SocketAuth" do
    defp open_socket(user, claims, params \\\\ %{}) do
      session = Sessions.generate_session_token(user)
      token = ApiToken.issue(user, session, DateTime.utc_now(), claims)
      ${ApiNameCamel}.SocketAuth.connect(Map.put(params, "token", token), %Phoenix.Socket{}, %{})
    end

    test "assigns the account the token is signed for while the user is in it", %{user: user, a: a} do
      claims = %{"account_id" => a.id, "scope" => "self"}
      assert {:ok, %{assigns: %{account_id: id}}} = open_socket(user, claims)
      assert id == a.id
      assert {:ok, socket} = open_socket(user, %{})
      refute Map.has_key?(socket.assigns, :account_id)
      assert :error = open_socket(user(), claims)
    end

    test "ignores an account_id param from the client", %{user: user, a: a} do
      assert {:ok, socket} = open_socket(user, %{}, %{"account_id" => a.id})
      refute Map.has_key?(socket.assigns, :account_id)
    end
  end

  describe "personal account" do
    defp owned(user),
      do: user |> Accounts.list_accounts() |> Enum.map(&{&1.name, &1.role})

    test "password registration" do
      user = user("solo")
      assert owned(user) == [{user.email |> String.split("@") |> hd(), "owner"}]
    end

    test "OAuth sign-up" do
      pending = OAuthAccounts.pending("github", %{"id" => "77"}, %{"access_token" => "t"})
      {:ok, user} = OAuthAccounts.complete_signup(pending, "oauth@example.com")
      assert owned(user) == [{"oauth", "owner"}]
    end

    defp register_passkey(email, params) do
      conn = Plug.Test.init_test_session(build_conn(), %{})
      key = %{key_id: :crypto.strong_rand_bytes(16), public_key: "pk"}
      {:ok, conn} = Passkeys.register(conn, key, email, params)
      assert %{"data" => %{"accounts" => [%{"role" => "owner"}]}} = json_response(conn, 200)
      Accounts.get_user_by_email(email)
    end

    test "passkey sign-up" do
      assert "key@example.com" |> register_passkey(%{}) |> owned() == [{"key", "owner"}]
    end

    test "invitation acceptance", %{user: user} do
      {:ok, invitation} =
        %Invitation{invited_by_id: user.id}
        |> Invitation.changeset(%{"email" => "guest@example.com"})
        |> Repo.insert()

      guest = register_passkey("guest@example.com", %{"token" => invitation.token})
      assert owned(guest) == [{"guest", "owner"}]
    end

    test "none when auto_create_account is off" do
      put_config_for_this_test(:auto_create_account, false)
      assert owned(user("none")) == []
    end
  end
end
`;

  return generateFile(
    { dir, filename: "accounts_tenancy_test.exs", content },
    "add_auth_accounts_tenancy_test",
  );
};

/** Migrates a SQLite file that already holds accounts and grants */
const add_auth_tenancy_migrations_test = async ({
  AppDir,
  AppNameSnake,
  AppNameCamel,
  ApiNameSnake,
  ApiNameCamel,
  Database,
}: ApiAppData) => {
  const dir = join(AppDir, `${AppNameSnake}_${ApiNameSnake}/test/${AppNameSnake}_${ApiNameSnake}`),
    content = `defmodule ${ApiNameCamel}.TenancyMigrationsTest do
  @moduledoc "Runs the tenancy migrations over a database that already holds accounts and grants."
  use ExUnit.Case, async: false
  @moduletag :db

  alias ${AppNameCamel}.AuthRepo, as: Repo

  @now "2026-01-01 00:00:00"

  setup do
    database = Path.join(System.tmp_dir!(), "tenancy_#{System.unique_integer([:positive])}.db")

    {:ok, repo} =
      Repo.start_link(
        name: nil,
        database: database,
        pool: DBConnection.ConnectionPool,
        pool_size: 2
      )

    previous = Repo.put_dynamic_repo(repo)
    migrate(repo, to: last_before())

    on_exit(fn ->
      Repo.put_dynamic_repo(previous)
      Enum.each(["", "-shm", "-wal"], &File.rm(database <> &1))
    end)

    {:ok, repo: repo}
  end

  defp migrate(repo, opts) do
    Ecto.Migrator.run(Repo, path(), :up, [dynamic_repo: repo, log: false] ++ opts)
  end

  defp path, do: Application.app_dir(:${AppNameSnake}_${ApiNameSnake}_db, "priv/auth_repo/migrations")

  defp last_before, do: version("rebuild_user_access") - 1

  defp last_tenancy, do: version("create_account_access_groups")

  defp version(name) do
    [file] = Path.wildcard(Path.join(path(), "*_#{name}.exs"))
    {version, _name} = file |> Path.basename() |> Integer.parse()
    version
  end

  defp insert(table, columns, values),
    do:
      Repo.query!(
        "INSERT INTO #{table} (#{columns}, inserted_at, updated_at) VALUES (#{Enum.map_join(values, ", ", &quoted/1)}, '#{@now}', '#{@now}')"
      )

  defp quoted(nil), do: "NULL"
  defp quoted(value), do: "'#{value}'"

  defp rows(sql), do: Repo.query!(sql).rows

  test "collapses duplicate grants, makes owners members, and rolls back", %{repo: repo} do
    insert("users", "id, email", ["u1", "one@example.com"])
    insert("users", "id, email", ["u2", "two@example.com"])
    insert("accounts", "id, name, owner_id", ["a1", "Old", "u1"])
    insert("access_tags", "name", ["reports"])
    insert("access_groups", "name", ["admins"])

    Enum.each(1..3, fn _ ->
      insert("user_access", "user_id, tag_id, group_id", ["u1", "reports", nil])
    end)

    insert("user_access", "user_id, tag_id, group_id", ["u1", "reports", "admins"])

    migrate(repo, to: last_tenancy())

    assert [["u1", nil], ["u1", "admins"]] =
             rows("SELECT user_id, group_id FROM user_access ORDER BY group_id")

    assert [[0]] = rows("SELECT COUNT(*) FROM user_access WHERE id IS NULL")

    assert [["Old", "u1", "owner"]] =
             rows("""
             SELECT a.name, m.user_id, m.role FROM accounts a
             JOIN account_members m ON m.account_id = a.id ORDER BY a.name
             """)

    rows("UPDATE user_access SET account_id = 'a1' WHERE group_id IS NULL")
    Ecto.Migrator.run(Repo, path(), :down, dynamic_repo: repo, log: false, to: last_before() + 1)
    assert [["admins"]] = rows("SELECT group_id FROM user_access")
  end

  test "logs what was locked or disabled before the log existed, so it can be appealed", %{
    repo: repo
  } do
    migrate(repo, to: version("create_admin_logs") - 1)
    [locked, member, account] = Enum.map(1..3, fn _ -> Ecto.UUID.generate() end)
    insert("users", "id, email, locked_at", [locked, "one@example.com", @now])
    insert("users", "id, email", [member, "two@example.com"])

    insert("accounts", "id, name, owner_id, disabled_at", [account, "Old", member, @now])
    migrate(repo, to: version("create_admin_logs"))

    assert [["account_disabled", "Old", nil], ["user_locked", nil, "one@example.com"]] =
             rows("SELECT action, account_name, target_email FROM admin_logs ORDER BY action")

    assert [["No reason recorded", "unknown"]] =
             rows("SELECT DISTINCT reason, actor_role FROM admin_logs")

    assert Enum.sort([[locked], [member]]) ==
             Enum.sort(rows("SELECT user_id FROM admin_notices WHERE emailed_at IS NOT NULL"))
  end
end
`;

  return Database === "sqlite"
    ? generateFile(
        { dir, filename: "tenancy_migrations_test.exs", content },
        "add_auth_tenancy_migrations_test",
      )
    : [];
};

export {
  add_auth_accounts_api_test,
  add_auth_accounts_tenancy_test,
  add_auth_tenancy_migrations_test,
};
