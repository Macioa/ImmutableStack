/**
 * Writes the auth app's adapters for <App>.AssetStream: who may read an asset, by the rules in
 * Accounts and Reach, and its download tokens, signed by ApiToken with a key of their own.
 *
 * @module generators/add_auth/add_auth_asset_stream
 * @example
 * ```ts
 * import { add_auth_asset_stream } from "@/generators/add_auth/add_auth_asset_stream";
 * await add_auth_asset_stream(apiAppData);
 * ```
 */
import { join } from "@/utils/path";
import { generateFiles } from "@/generators/index";
import { ApiAppData } from "@/generators/add_api";
import { has_asset_stream } from "@/readers/has_asset_stream";

const auth = ({
  AppNameSnake,
  AppNameCamel,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.AssetStream.Auth do
  @moduledoc """
  Who may read an asset, by the same rules as the rest of the project. The user is read again for each
  grant and each download, so locking them or taking access away counts at once.

  | Asset | Readers |
  |---|---|
  | \`public: true\` | Everyone signed in |
  | \`owner: {:user, id}\` | That user |
  | \`owner: {:account, id}\` | The account's members |
  | The same, with tags or groups | Members who hold one of them in the account |
  | Tags or groups without an owner | Users who hold one of them app-wide |
  | None of these | Nobody |

  ## Examples

      config :${AppNameSnake}, ${AppNameCamel}.AssetStream, auth: ${ApiNameCamel}.AssetStream.Auth
  """
  @behaviour ImmAssetStream.Auth

  alias ${AppNameCamel}.AuthRepo
  alias ${ApiNameCamel}.Accounts
  alias ${ApiNameCamel}.Accounts.{Reach, User}
  alias ImmAssetStream.{Asset, Subject}

  @impl true
  def subject(%{assigns: %{current_user: %User{id: id}}}), do: load(id)
  def subject(_conn), do: :error

  @impl true
  def load(id) do
    case User |> AuthRepo.get(id) |> Accounts.unlocked() do
      nil -> :error
      user -> {:ok, %Subject{id: id, data: user}}
    end
  end

  @impl true
  def allowed?(_subject, %Asset{public: true}), do: true
  def allowed?(nil, _asset), do: false
  def allowed?(%Subject{id: id}, %Asset{owner: {:user, id}}), do: true
  def allowed?(_subject, %Asset{owner: {:user, _id}}), do: false

  def allowed?(%Subject{data: user}, %Asset{owner: {:account, id}, tags: [], groups: []}),
    do: Accounts.account_member?(id, user)

  def allowed?(%Subject{data: user}, %Asset{owner: {:account, id}} = asset),
    do: user |> Reach.of(asset.tags, asset.groups) |> Map.has_key?(id)

  def allowed?(%Subject{data: user}, asset),
    do: Accounts.user_has_access?(user, asset.tags, asset.groups)
end
`;

const token = ({
  AppNameSnake,
  AppNameCamel,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.AssetStream.Token do
  @moduledoc """
  Signs what opens one file for a few minutes: a PASETO v4.public token, like the access tokens. Its key
  is derived from API_TOKEN_SIGNING_SEED, so neither kind of token is accepted as the other.

  ## Examples

      config :${AppNameSnake}, ${AppNameCamel}.AssetStream, token: ${ApiNameCamel}.AssetStream.Token

      # For an edge function that checks tokens itself
      Base.encode64(${ApiNameCamel}.AssetStream.Token.public_key())
  """
  @behaviour ImmAssetStream.Token

  alias ${ApiNameCamel}.Accounts.ApiToken

  @purpose "asset stream"

  @impl true
  def sign(claims, ttl) do
    {_public, secret} = ApiToken.keypair(@purpose)
    expires_at = DateTime.add(DateTime.utc_now(), ttl, :second)

    token =
      claims
      |> Map.put("exp", DateTime.to_iso8601(expires_at))
      |> Jason.encode!()
      |> ApiToken.sign(secret)

    {:ok, token, expires_at}
  end

  @impl true
  def verify(token), do: ApiToken.claims(token, public_key())

  @doc "The key that checks these tokens. It can't sign any."
  def public_key, do: @purpose |> ApiToken.keypair() |> elem(0)
end
`;

const test = ({
  AppNameCamel,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.AssetStreamTest do
  @moduledoc "Who may read an asset, and the tokens that open one."
  use ${ApiNameCamel}.ConnCase, async: false

  import ${ApiNameCamel}.AuthTestHelpers

  alias ${AppNameCamel}.AuthRepo
  alias ${ApiNameCamel}.Accounts
  alias ${ApiNameCamel}.Accounts.{ApiToken, Offers}
  alias ${ApiNameCamel}.AssetStream.{Auth, Token}
  alias ImmAssetStream.{Asset, Subject}

  setup do
    :ok = Ecto.Adapters.SQL.Sandbox.checkout(AuthRepo)
    ${ApiNameCamel}.IthibatiHelpers.claim_instance!()
    :ok
  end

  @claims %{"sub" => "u1", "aid" => "report", "size" => 5}

  defp asset(fields), do: struct!(%Asset{id: "report", revision: "r1"}, fields)
  defp subject(user), do: %Subject{id: user.id, data: user}
  defp allowed?(user, fields), do: Auth.allowed?(subject(user), asset(fields))

  describe "who may read an asset" do
    test "a public one everyone, and one without any rule nobody" do
      user = user()

      assert Auth.allowed?(nil, asset(public: true))
      refute Auth.allowed?(nil, asset(owner: {:user, user.id}))
      refute allowed?(user, [])
    end

    test "a user's own only that user, whatever tags it has" do
      {user, other} = {user(), user()}

      assert allowed?(user, owner: {:user, user.id})
      refute allowed?(other, owner: {:user, user.id})
      refute allowed?(other, owner: {:user, user.id}, tags: ["reports"])
    end

    test "an account's its members, and with a tag only who holds it there" do
      {owner, stranger} = {user(), user()}
      account = account(owner, "Acme")
      member = member(account)
      own = [owner: {:account, account.id}]

      assert allowed?(owner, own)
      assert allowed?(member, own)
      refute allowed?(stranger, own)

      refute allowed?(member, own ++ [tags: ["account_admin"]])
      {:ok, _offer} = Offers.make_admin(account, member)
      assert allowed?(member, own ++ [tags: ["account_admin"]])
    end

    test "a tag held in another account opens nothing here, and an owner needs the tag too" do
      {owner, stranger} = {user(), user()}
      {account, other} = {account(owner, "Acme"), account(stranger, "Globex")}
      {holder, member} = {member(account), member(account)}
      tag("reports", :account)
      account |> offer(tag: "reports") |> hold(holder)
      other |> offer(tag: "reports") |> hold(stranger)
      report = [owner: {:account, account.id}, tags: ["reports"]]

      assert allowed?(holder, report)
      Enum.each([member, stranger, owner], &refute(allowed?(&1, report)))
    end

    test "an account's with a group, or a tag the group contains, only who holds the group there" do
      account = account(user(), "Acme")
      {holder, member} = {member(account), member(account)}
      tag("invoices", :account)
      group("finance", :account, ["invoices"])
      account |> offer(group: "finance") |> hold(holder)
      own = [owner: {:account, account.id}]

      for rule <- [[groups: ["finance"]], [tags: ["invoices"]]] do
        assert allowed?(holder, own ++ rule)
        Enum.each([member, user()], &refute(allowed?(&1, own ++ rule)))
      end

      refute allowed?(holder, own ++ [groups: ["legal"]])
    end

    test "one with a tag or group and no owner, who holds it app-wide" do
      {press, editor, other} = {user(), user(), user()}
      tag("press", :app)
      tag("articles", :app)
      group("editors", :app, ["articles"])
      {:ok, _grant} = Accounts.grant_access(press, "press")
      {:ok, _grant} = Accounts.grant_access(editor, "articles", group: "editors")

      assert allowed?(press, tags: ["press"])
      Enum.each([editor, other], &refute(allowed?(&1, tags: ["press"])))
      assert allowed?(editor, groups: ["editors"])
      Enum.each([press, other], &refute(allowed?(&1, groups: ["editors"])))
    end

    test "one with a tag and no owner, not who holds the tag only in an account" do
      account = account(user(), "Acme")
      holder = member(account)
      tag("reports", :account)
      account |> offer(tag: "reports") |> hold(holder)

      refute allowed?(holder, tags: ["reports"])
    end

    test "a locked user nothing, from the next request on" do
      user = user()
      conn = Plug.Conn.assign(build_conn(), :current_user, user)
      assert {:ok, %Subject{id: id}} = Auth.subject(conn)
      assert id == user.id

      user |> Ecto.Changeset.change(locked_at: DateTime.utc_now(:second)) |> AuthRepo.update!()

      assert Auth.subject(conn) == :error
      assert Auth.load(user.id) == :error
      assert Auth.load(Ecto.UUID.generate()) == :error
    end
  end

  describe "tokens" do
    test "return their claims until they expire" do
      {:ok, token, expires_at} = Token.sign(@claims, 60)

      assert {:ok, claims} = Token.verify(token)
      assert Map.take(claims, Map.keys(@claims)) == @claims
      assert_in_delta DateTime.diff(expires_at, DateTime.utc_now()), 60, 2

      {:ok, expired, _expires_at} = Token.sign(@claims, -1)
      assert Token.verify(expired) == :error
      assert Token.verify("v4.public.nope") == :error
    end

    test "an asset token can't sign in, and an access token opens no asset" do
      user = user()
      session = Accounts.generate_user_session_token(user)
      {:ok, asset_token, _expires_at} = Token.sign(%{"sub" => user.id}, 60)

      assert ApiToken.user_from_token(asset_token) == nil
      assert user |> ApiToken.issue(session) |> Token.verify() == :error
    end
  end
end
`;

const add_auth_asset_stream = async (apiAppData: ApiAppData) => {
  const { AuthLibDir, AppDir, AppNameSnake } = apiAppData,
    authApp = `${AppNameSnake}_auth`;
  if (!has_asset_stream(apiAppData)) return [];

  return generateFiles(
    [
      [join(AuthLibDir, "asset_stream"), "auth.ex", auth(apiAppData)],
      [join(AuthLibDir, "asset_stream"), "token.ex", token(apiAppData)],
      [join(AppDir, `${authApp}/test/${authApp}`), "asset_stream_test.exs", test(apiAppData)],
    ],
    "add_auth_asset_stream",
  );
};

export { add_auth_asset_stream };
