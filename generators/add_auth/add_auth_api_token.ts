/**
 * Writes the API token module, its JSON controller and their tests.
 *
 * Short-lived PASETO v4.public access tokens for API nodes. The session token stays the
 * refresh token (database-backed, revocable); POST /api/users/token trades it for a new one.
 *
 * @module generators/add_auth/add_auth_api_token
 * @example
 * ```ts
 * import { add_auth_api_token } from "@/generators/add_auth/add_auth_api_token";
 * add_auth_api_token(apiAppData);
 * ```
 */

import { edit_once } from "../../utils/edit_once";
import { join } from "../../utils/path";
import { generateFiles, type FileTable } from "..";
import { ApiAppData } from "../add_api";
import { authSecret } from "./prod_secrets";

const signingSeed = authSecret("API_TOKEN_SIGNING_SEED");

const api_token_module = ({
  AppNameCamel: _AppNameCamel,
  AuthAppAtom,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.Accounts.ApiToken do
  @moduledoc """
  Short-lived PASETO v4.public access tokens for API nodes.

  The session token stays the refresh token: it lives in the database and is
  revoked on log out. An access token is signed with Ed25519 and carries the
  user's id, email, access (tag and group ids) and the account it acts in, so an API node checks it
  without any database, even one running apart from the auth app. It stays valid
  until it expires (default 15 minutes) even after its session is revoked or the
  user's access changes. Refresh it at POST /api/users/token.

  The account is a claim, never a request header: \`account_id\` and \`scope\` ("self" or
  "subtree") come from the session's family in \`SessionRotation\` and are signed in only while
  the user is still a member. Switch account at POST /api/users/token with account_id.

  The signing seed is the api_token keys file (API_TOKEN_SIGNING_SEED),
  32 bytes in url-safe base64. Generate one with ${signingSeed.generate}.

  ## Examples

      %{"access_token" => token} = ${ApiNameCamel}.Accounts.ApiToken.grant(session_token)
      ${ApiNameCamel}.Accounts.ApiToken.user_from_token(token)

  Signing uses the PASETO spec's pre-authentication encoding: a count, then each piece with its length.
  """
  alias Ithibati.Web.Gate

  alias ${ApiNameCamel}.Accounts

  @header "v4.public."

  @doc """
  Grants an access token for a session token, or %{} when the session is gone. It is signed for the
  family's account, or with none chosen (or one the user left) for the first account shared with the
  user, else their first, which the family then keeps.
  """
  def grant(session_token) when is_binary(session_token) do
    case Accounts.get_user_by_session_token(session_token) do
      nil -> %{}
      user -> %{access_token: issue(user, session_token, DateTime.utc_now(), stored_account(user, session_token)), expires_in: ttl()}
    end
  end

  def grant(_session_token), do: %{}

  defp stored_account(user, session_token) do
    case account_claims(user, Accounts.SessionRotation.account(session_token)) do
      claims when map_size(claims) == 0 -> keep_default(session_token, user, default_account(user))
      claims -> claims
    end
  end

  defp keep_default(_session_token, _user, claims) when map_size(claims) == 0, do: claims

  defp keep_default(session_token, user, %{"account_id" => id, "scope" => scope} = claims) do
    Accounts.SessionRotation.select_account(session_token, user, id, scope)
    claims
  end

  @doc "The account a session with none chosen is signed for: the first shared with the user, else their first."
  def default_account(user) do
    accounts = Accounts.list_accounts(user)

    case Enum.find(accounts, &(&1.role != "owner")) || List.first(accounts) do
      nil -> %{}
      %{id: id} -> %{"account_id" => id, "scope" => "self"}
    end
  end

  @doc "The account_id and scope claims when the user is a member of the account, else %{}."
  def account_claims(user, %{"account_id" => id} = params) when is_binary(id) do
    with {:ok, id} <- Ecto.UUID.cast(id),
         true <- Accounts.account_member?(id, user) do
      %{"account_id" => id, "scope" => scope(params["scope"])}
    else
      _ -> %{}
    end
  end

  def account_claims(_user, _params), do: %{}

  defp scope("subtree"), do: "subtree"
  defp scope(_scope), do: "self"

  @doc "Grants an access token for a url-safe base64 session token."
  def grant_encoded(encoded), do: encoded |> decode_session() |> grant()

  @doc """
  Decodes a url-safe base64 session token, or returns nil.

      ${ApiNameCamel}.Accounts.ApiToken.decode_session(Base.url_encode64(session_token))
  """
  def decode_session(encoded) when is_binary(encoded) do
    case Base.url_decode64(encoded) do
      {:ok, session_token} -> session_token
      :error -> nil
    end
  end

  def decode_session(_encoded), do: nil

  @doc "Signs an access token for the user, their access, the session it came from and its account claims."
  def issue(user, session_token, now \\\\ DateTime.utc_now(), account \\\\ %{}) do
    access = Accounts.user_access(user)

    %{
      "sub" => to_string(user.id),
      "email" => user.email,
      "tags" => access.tags,
      "groups" => access.groups,
      "sid" => Gate.live_socket_id(session_token),
      "iat" => DateTime.to_iso8601(now),
      "exp" => now |> DateTime.add(ttl(), :second) |> DateTime.to_iso8601()
    }
    |> Map.merge(account)
    |> Jason.encode!()
    |> sign(secret_key())
  end

  @doc "Returns the claims of a valid, unexpired access token, or :error."
  def verify(token, now \\\\ DateTime.utc_now()), do: claims(token, public_key(), now)

  @doc "Returns the claims of a token signed for a public key and not expired, or :error."
  def claims(token, public, now \\\\ DateTime.utc_now()) do
    with {:ok, message} <- open(token, public),
         {:ok, claims} <- Jason.decode(message),
         {:ok, exp, _offset} <- DateTime.from_iso8601(claims["exp"] || ""),
         :gt <- DateTime.compare(exp, now) do
      {:ok, claims}
    else
      _ -> :error
    end
  end

  @doc """
  Returns the user of a valid access token from its claims alone, or nil: the id and email,
  without reading the database. \`access_from_token/1\` gives the tags and groups it carries.
  """
  def user_from_token(token) do
    case verify(token) do
      {:ok, %{"sub" => id} = claims} -> %${ApiNameCamel}.Accounts.User{id: id, email: claims["email"]}
      :error -> nil
    end
  end

  @doc "Returns the tag and group ids a valid access token carries, or nil."
  def access_from_token(token) do
    case verify(token) do
      {:ok, claims} -> %{tags: claims["tags"] || [], groups: claims["groups"] || []}
      :error -> nil
    end
  end

  @doc "Returns {account_id, scope} from a valid access token's claims, or nil."
  def account_from_token(token) do
    case verify(token) do
      {:ok, %{"account_id" => id} = claims} -> {id, claims["scope"] || "self"}
      _none -> nil
    end
  end

  @doc "True when the string looks like an access token rather than a session token."
  def access_token?(@header <> _rest), do: true
  def access_token?(_token), do: false

  @doc "Access token lifetime in seconds (config :ttl, default 900)."
  def ttl, do: Keyword.get(config(), :ttl, 900)

  @doc "Signs a message with the Ed25519 secret key into a token with the header."
  def sign(message, secret) do
    signature = :crypto.sign(:eddsa, :none, pae([@header, message, "", ""]), [secret, :ed25519])
    @header <> Base.url_encode64(message <> signature, padding: false)
  end

  @doc "Verifies a token with the Ed25519 public key: {:ok, message} or :error."
  def open(@header <> body, public) do
    with false <- String.contains?(body, "."),
         {:ok, raw} when byte_size(raw) > 64 <- Base.url_decode64(body, padding: false),
         {message, signature} = split(raw),
         true <- :crypto.verify(:eddsa, :none, pae([@header, message, "", ""]), signature, [public, :ed25519]) do
      {:ok, message}
    else
      _ -> :error
    end
  end

  def open(_token, _public), do: :error

  defp split(raw), do: {binary_part(raw, 0, byte_size(raw) - 64), binary_part(raw, byte_size(raw), -64)}

  defp pae(pieces), do: Enum.reduce(pieces, le64(length(pieces)), &(&2 <> le64(byte_size(&1)) <> &1))
  defp le64(n), do: <<n::little-unsigned-64>>

  @doc "A {public, secret} key pair for another kind of token, derived from the signing seed."
  def keypair(purpose),
    do: :crypto.generate_key(:eddsa, :ed25519, :crypto.mac(:hmac, :sha256, seed(), purpose))

  defp secret_key, do: keypair() |> elem(1)
  defp public_key, do: keypair() |> elem(0)
  defp keypair, do: :crypto.generate_key(:eddsa, :ed25519, seed())

  defp seed do
    case config() |> Keyword.get(:seed) |> decode_seed() do
      <<seed::binary-size(32)>> -> seed
      _ -> raise "API token signing seed must be 32 bytes in url-safe base64 (API_TOKEN_SIGNING_SEED)"
    end
  end

  defp decode_seed(nil), do: nil
  defp decode_seed(seed), do: Base.url_decode64!(seed, padding: false)

  defp config, do: Application.get_env(${AuthAppAtom}, __MODULE__, [])
end
`;

const api_token_controller = ({
  AppNameCamel: _AppNameCamel,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.ApiTokenJSONController do
  @moduledoc """
  Issues a signed-in user a short-lived access token for the API apps.

  ## Examples

      post("/users/token", ApiTokenJSONController, :create)

  Only a body that names account_id switches the session's account; null clears it. With no session
  (a parallel refresh already rotated the cookie) the answer is 409 or 401, as for any refresh.

  The bodies are built inline and declared in __openapi__/0 for mix swagger.update.
  """
  use ${ApiNameCamel}, :controller
  use ImmSpecNSwag.DeclareAuth

  alias ${ApiNameCamel}.Accounts
  alias ${ApiNameCamel}.Accounts.ApiToken
  alias ${ApiNameCamel}.Accounts.SessionRotation
  alias ${ApiNameCamel}.UserAuth

  alias ImmSpecNSwag.ImmErrorBody, as: ErrorBody

  @doc false
  def __openapi__,
    do: %{
      create: %{
        request: %{
          type: "object",
          properties: %{
            account_id: %{type: "string", format: "uuid", description: "Account the token acts in"},
            scope: %{type: "string", enum: ["self", "subtree"], description: "subtree: reads include sub-accounts"}
          }
        },
        responses: %{
          200 => %{
            type: "object",
            required: ["expires_in"],
            properties: ${ApiNameCamel}.ApiSchemas.grant_properties()
          }
        }
      }
    }

  @doc """
  Trades the refresh token for a fresh access token.

  A browser sends the HttpOnly refresh cookie: it is rotated, and the response sets the new one.
  A parallel refresh with an already rotated cookie answers 409 so the client retries with the
  cookie the first response set. A body with account_id (and scope "self" or "subtree") first
  switches the session's account: 403 when the user is not a member, null clears it. Scripts without the cookie may still send a session token as a
  Bearer header; that token is not rotated.
  """
  @auth :public
  def create(conn, params) do
    case select_account(conn, params) do
      :ok -> refresh(conn)
      {:error, status, message} -> conn |> put_status(status) |> json(ErrorBody.error(message))
    end
  end

  defp refresh(conn) do
    case UserAuth.refresh_token(conn) do
      nil -> conn |> session_token() |> ApiToken.grant() |> answer(conn)
      _cookie -> conn |> UserAuth.rotate_refresh_cookie() |> rotated()
    end
  end

  defp rotated({:ok, conn, _token}), do: json(conn, ${ApiNameCamel}.ResponseBodies.expires_in(ApiToken.ttl()))

  defp rotated({:error, conn, :rotated}),
    do: conn |> put_status(:conflict) |> json(ErrorBody.error("Refresh token already rotated"))

  defp rotated({:error, conn, _reason}), do: answer(%{}, conn)

  defp answer(grant, conn) when map_size(grant) == 0,
    do: conn |> put_status(:unauthorized) |> json(ErrorBody.error("Not authenticated"))

  defp answer(grant, conn), do: json(conn, grant)

  defp select_account(conn, %{"account_id" => id} = params) do
    token = UserAuth.refresh_token(conn) || session_token(conn)

    case {token && Accounts.get_user_by_session_token(token), id} do
      {nil, _id} -> :ok
      {user, nil} -> SessionRotation.select_account(token, user, nil, nil)
      {user, _id} -> member_account(token, user, ApiToken.account_claims(user, params))
    end
  end

  defp select_account(_conn, _params), do: :ok

  defp member_account(_token, _user, claims) when map_size(claims) == 0,
    do: {:error, :forbidden, "Forbidden"}

  defp member_account(token, user, %{"account_id" => id, "scope" => scope}),
    do: SessionRotation.select_account(token, user, id, scope)

  defp session_token(conn) do
    case get_req_header(conn, "authorization") do
      ["Bearer " <> encoded] -> ApiToken.decode_session(encoded)
      _none -> nil
    end
  end
end
`;

const api_token_test = ({
  AppNameSnake,
  AppNameCamel,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.ApiTokenTest do
  @moduledoc """
  Signing is checked against the official test vector 4-S-1 (paseto-standard/test-vectors).
  """
  use ${ApiNameCamel}.ConnCase, async: false

  import ${ApiNameCamel}.AuthTestHelpers, only: [by: 0]

  import Ecto.Query

  alias Ecto.Adapters.SQL.Sandbox
  alias Ithibati.Identity.Sessions
  alias Ithibati.Web.Gate

  alias ${ApiNameCamel}.Accounts
  alias ${ApiNameCamel}.Accounts.ApiToken

  alias ${AppNameCamel}.AuthRepo, as: Repo

  @password "correct horse battery"

  setup do
    :ok = Sandbox.checkout(Repo)
    ${ApiNameCamel}.IthibatiHelpers.claim_instance!()

    {:ok, user: ${ApiNameCamel}.IthibatiHelpers.register_user!(@password)}
  end

  defp bearer(token), do: put_req_header(build_conn(), "authorization", "Bearer " <> token)

  describe "PASETO v4.public" do
    @secret "b4cbfb43df4ce210727d953e4a713307fa19bb7d9f85041438d9e11b942a37741eb9dbbbbc047c03fd70604e0071f0987e16b28b757225c11f00415d0e20b1a2"
    @public "1eb9dbbbbc047c03fd70604e0071f0987e16b28b757225c11f00415d0e20b1a2"
    @message ~s({"data":"this is a signed message","exp":"2022-01-01T00:00:00+00:00"})
    @token "v4.public.eyJkYXRhIjoidGhpcyBpcyBhIHNpZ25lZCBtZXNzYWdlIiwiZXhwIjoiMjAyMi0wMS0wMVQwMDowMDowMCswMDowMCJ9bg_XBBzds8lTZShVlwwKSgeKpLT3yukTw6JUz3W4h_ExsQV-P0V54zemZDcAxFaSeef1QlXEFtkqxT1ciiQEDA"

    test "signs and opens the spec's test vector" do
      seed = @secret |> Base.decode16!(case: :lower) |> binary_part(0, 32)
      public = Base.decode16!(@public, case: :lower)

      assert ApiToken.sign(@message, seed) == @token
      assert ApiToken.open(@token, public) == {:ok, @message}
    end

    test "rejects a changed signature, a footer and a session token" do
      public = Base.decode16!(@public, case: :lower)

      assert ApiToken.open(String.replace(@token, "bg_XB", "bg_XC"), public) == :error
      assert ApiToken.open(@token <> ".Zm9vdGVy", public) == :error
      assert ApiToken.open("c2Vzc2lvbg", public) == :error
    end
  end

  describe "access tokens" do
    test "carry the user and the session's socket id until they expire", %{user: user} do
      session = Sessions.generate_session_token(user)
      token = ApiToken.issue(user, session)

      assert {:ok, %{"sub" => sub, "sid" => sid}} = ApiToken.verify(token)
      assert sub == to_string(user.id)
      assert sid == Gate.live_socket_id(session)
      assert ApiToken.user_from_token(token).id == user.id

      later = DateTime.add(DateTime.utc_now(), ApiToken.ttl() + 1, :second)
      assert ApiToken.verify(token, later) == :error
    end

    test "are not granted for a revoked session", %{user: user} do
      session = Sessions.generate_session_token(user)
      Accounts.delete_user_session_token(session)

      assert ApiToken.grant(session) == %{}
    end
  end

  describe "endpoints" do
    test "log in sets both tokens in HttpOnly cookies and returns neither in the body",
         %{user: user} do
      conn = build_conn() |> post("/api/users/log_in", %{email: user.email, password: @password})
      _body = signed_in_response(conn, 200)
      cookie = conn.resp_cookies["_${AppNameSnake}_${ApiNameSnake}_refresh"]
      access_cookie = conn.resp_cookies["_${AppNameSnake}_access"]

      assert %{path: "/", max_age: 900} = access_cookie
      assert {:ok, %{"sub" => sub}} = ApiToken.verify(access_cookie.value)
      assert sub == to_string(user.id)
      assert %{http_only: true, secure: true, same_site: "Strict", path: "/api/users"} = cookie
      assert Accounts.get_user_by_session_token(cookie.value).id == user.id
    end

    test "POST /api/users/token trades the session token for a new access token", %{user: user} do
      session = user |> Sessions.generate_session_token() |> Base.url_encode64()

      assert %{"access_token" => access} = session |> bearer() |> post("/api/users/token") |> json_response(200)
      assert ApiToken.user_from_token(access).id == user.id
    end

    test "POST /api/users/token refuses an access token and a revoked session", %{user: user} do
      raw = Sessions.generate_session_token(user)
      access = ApiToken.issue(user, raw)

      assert access |> bearer() |> post("/api/users/token") |> json_response(401)

      Accounts.delete_user_session_token(raw)
      assert raw |> Base.url_encode64() |> bearer() |> post("/api/users/token") |> json_response(401)
    end
  end

  describe "refresh cookie rotation" do
    @cookie "_${AppNameSnake}_${ApiNameSnake}_refresh"

    defp signed_in(user) do
      conn = build_conn() |> post("/api/users/log_in", %{email: user.email, password: @password})
      conn.resp_cookies[@cookie].value
    end

    defp refresh(token), do: build_conn() |> put_req_cookie(@cookie, token) |> post("/api/users/token")

    defp rotation(token),
      do: Repo.get_by!(Accounts.SessionRotation, token_hash: Accounts.SessionRotation.digest(token))

    test "trades the cookie for a new one and an access token", %{user: user} do
      old = signed_in(user)
      conn = refresh(old)
      new = conn.resp_cookies[@cookie].value

      assert %{"expires_in" => 900} = signed_in_response(conn, 200)
      assert ApiToken.user_from_token(access_cookie(conn)).id == user.id
      assert new != old
      assert Accounts.get_user_by_session_token(old) == nil
      assert Accounts.get_user_by_session_token(new).id == user.id
      assert rotation(old).family_id == rotation(new).family_id
      assert rotation(old).consumed_at
    end

    test "a parallel refresh within the grace window answers 409 and keeps the family", %{user: user} do
      old = signed_in(user)
      new = refresh(old).resp_cookies[@cookie].value

      assert refresh(old) |> json_response(409)
      assert Accounts.get_user_by_session_token(new).id == user.id
    end

    test "reusing a rotated token after the grace window revokes the whole family", %{user: user} do
      old = signed_in(user)
      new = refresh(old).resp_cookies[@cookie].value

      old
      |> rotation()
      |> Ecto.Changeset.change(consumed_at: DateTime.add(DateTime.utc_now(), -3600))
      |> Repo.update!()

      conn = refresh(old)
      assert json_response(conn, 401)
      assert conn.resp_cookies[@cookie].max_age == 0
      assert Accounts.get_user_by_session_token(new) == nil
      assert refresh(new) |> json_response(401)
    end

    test "a session from before rotation starts a family on its first refresh", %{user: user} do
      legacy = Sessions.generate_session_token(user)
      conn = refresh(legacy)

      assert signed_in_response(conn, 200)
      assert Accounts.get_user_by_session_token(conn.resp_cookies[@cookie].value).id == user.id
      assert Accounts.get_user_by_session_token(legacy) == nil
    end

    test "a family older than SESSION_MAX_HOURS is revoked on refresh", %{user: user} do
      token = signed_in(user)

      Repo.update_all(
        from(r in Accounts.SessionRotation, where: r.family_id == ^rotation(token).family_id),
        set: [inserted_at: DateTime.add(DateTime.utc_now(), -13 * 3600)]
      )

      assert refresh(token) |> json_response(401)
      assert Accounts.get_user_by_session_token(token) == nil
    end

    test "a session idle past SESSION_IDLE_MINUTES is refused", %{user: user} do
      token = signed_in(user)

      Repo.update_all(
        from(s in Ithibati.Session, where: s.token_hash == ^Accounts.SessionRotation.digest(token)),
        set: [inserted_at: DateTime.add(DateTime.utc_now(), -31 * 60)]
      )

      assert Accounts.get_user_by_session_token(token) == nil
      assert refresh(token) |> json_response(401)
    end

    test "with no cookie and no bearer the endpoint answers 401" do
      assert build_conn() |> post("/api/users/token") |> json_response(401)
    end

    test "the access cookie alone authenticates the auth app's own API", %{user: user} do
      access = user |> signed_in() |> refresh() |> access_cookie()

      assert %{"data" => %{"email" => email}} =
               build_conn()
               |> put_req_cookie("_${AppNameSnake}_access", access)
               |> get("/api/users/settings")
               |> json_response(200)

      assert email == user.email
    end

    test "an access token still works as a bearer header for API clients", %{user: user} do
      access = user |> signed_in() |> refresh() |> access_cookie()

      assert %{"data" => _} =
               access |> bearer() |> get("/api/users/settings") |> json_response(200)
    end

    test "switching account signs it into the access cookie and keeps it across refreshes", %{user: user} do
      {:ok, account} = Accounts.create_account(user, %{name: "Team"})
      switch = fn token, body -> build_conn() |> put_req_cookie(@cookie, token) |> post("/api/users/token", body) end
      conn = switch.(signed_in(user), %{account_id: account.id, scope: "subtree"})

      assert signed_in_response(conn, 200)
      assert ApiToken.account_from_token(access_cookie(conn)) == {account.id, "subtree"}

      next = refresh(conn.resp_cookies[@cookie].value)
      assert ApiToken.account_from_token(access_cookie(next)) == {account.id, "subtree"}

      settings = build_conn() |> put_req_cookie("_${AppNameSnake}_access", access_cookie(next)) |> get("/api/users/settings")
      assert %{"current_account_id" => current, "account_scope" => "subtree"} = json_response(settings, 200)["data"]
      assert current == account.id

      cleared = switch.(next.resp_cookies[@cookie].value, %{account_id: nil})
      refute ApiToken.account_from_token(access_cookie(cleared)) == {account.id, "subtree"}
    end

    test "a session keeps the default account it started in after the user joins a shared one", %{user: user} do
      first = user |> signed_in() |> refresh()
      {own, "self"} = ApiToken.account_from_token(access_cookie(first))

      {:ok, shared} = Accounts.create_account(${ApiNameCamel}.IthibatiHelpers.register_user!(@password), %{name: "Shared"})
      {:ok, _member} = Accounts.add_account_member(shared, user, by())

      next = refresh(first.resp_cookies[@cookie].value)
      assert ApiToken.account_from_token(access_cookie(next)) == {own, "self"}
    end

    test "a switch sent with a cookie a parallel refresh already rotated answers 409", %{user: user} do
      {:ok, account} = Accounts.create_account(user, %{name: "Team"})
      old = signed_in(user)
      assert refresh(old) |> json_response(200)

      conn = build_conn() |> put_req_cookie(@cookie, old) |> post("/api/users/token", %{account_id: account.id})
      assert json_response(conn, 409)
    end

    test "switching to an account the user is not in answers 403 and keeps the session", %{user: user} do
      {:ok, theirs} = Accounts.create_account(${ApiNameCamel}.IthibatiHelpers.register_user!(@password), %{name: "Theirs"})
      token = signed_in(user)
      conn = build_conn() |> put_req_cookie(@cookie, token) |> post("/api/users/token", %{account_id: theirs.id})

      assert json_response(conn, 403)
      refute Map.has_key?(conn.resp_cookies, @cookie)
      assert Accounts.get_user_by_session_token(token).id == user.id
    end

    test "log out revokes the cookie's session and expires the cookie", %{user: user} do
      token = signed_in(user)
      conn = build_conn() |> put_req_cookie(@cookie, token) |> delete("/api/users/log_out")

      assert conn.resp_cookies[@cookie].max_age == 0
      assert conn.resp_cookies["_${AppNameSnake}_access"].max_age == 0
      assert Accounts.get_user_by_session_token(token) == nil
    end
  end
end
`;

const api_auth_test = ({
  AppNameCamel,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.Plugs.ApiAuthTest do
  use ExUnit.Case, async: false
  @moduletag :db

  import Plug.Conn
  import Plug.Test

  alias Ecto.Adapters.SQL.Sandbox
  alias Ithibati.Identity.Sessions
  alias Ithibati.Web.Gate

  alias ${ApiNameCamel}.Accounts
  alias ${ApiNameCamel}.Accounts.ApiToken
  alias ${ApiNameCamel}.Plugs.ApiAuth

  setup do
    :ok = Sandbox.checkout(${AppNameCamel}.AuthRepo)
    user = ${ApiNameCamel}.IthibatiHelpers.register_user!()

    {:ok, user: user, session: Sessions.generate_session_token(user)}
  end

  defp call(token), do: conn(:get, "/api") |> put_req_header("authorization", "Bearer " <> token) |> ApiAuth.call([])

  test "accepts an access token without a session lookup", %{user: user, session: session} do
    token = ApiToken.issue(user, session)
    Accounts.delete_user_session_token(session)

    assert call(token).assigns.current_user.id == user.id
  end

  test "still accepts a session token", %{user: user, session: session} do
    assert call(Base.url_encode64(session)).assigns.current_user.id == user.id
  end

  test "refuses an expired access token", %{user: user, session: session} do
    past = DateTime.add(DateTime.utc_now(), -(ApiToken.ttl() + 1), :second)
    conn = user |> ApiToken.issue(session, past) |> call()

    assert conn.halted and conn.status == 401
  end

  test "names the socket after the session for either token", %{user: user, session: session} do
    sid = Gate.live_socket_id(session)

    assert ApiAuth.socket_id(ApiToken.issue(user, session)) == sid
    assert ApiAuth.socket_id(Base.url_encode64(session)) == sid
  end
end
`;

const socket_auth_test = ({
  AppNameSnake,
  AppNameCamel,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.SocketAuthTest do
  use ExUnit.Case, async: false
  @moduletag :db

  alias Ecto.Adapters.SQL.Sandbox
  alias Ithibati.Identity.Sessions

  alias ${ApiNameCamel}.Accounts.ApiToken
  alias ${ApiNameCamel}.Plugs.ApiAuth
  alias ${ApiNameCamel}.Plugs.RequireAccess
  alias ${ApiNameCamel}.SocketAuth

  setup do
    :ok = Sandbox.checkout(${AppNameCamel}.AuthRepo)
    owner = ${ApiNameCamel}.IthibatiHelpers.claim_instance!()
    user = ${ApiNameCamel}.IthibatiHelpers.register_user!()

    {:ok,
     user: user,
     owner: owner,
     access: ApiToken.issue(user, Sessions.generate_session_token(user))}
  end

  defp socket, do: %Phoenix.Socket{assigns: %{}}

  test "the access cookie signs the socket in", %{user: user, access: access} do
    {:ok, socket} = SocketAuth.connect(%{}, socket(), %{session: %{"access_token" => access}})
    assert socket.assigns.current_user.id == user.id
    assert SocketAuth.id(socket)
  end

  test "a socket with no cookie or token is refused" do
    assert SocketAuth.connect(%{}, socket(), %{session: %{"access_token" => nil}}) == :error
    assert SocketAuth.connect(%{}, socket(), %{}) == :error
  end

  test "a bad token is refused" do
    assert SocketAuth.connect(%{"token" => "nope"}, socket(), %{}) == :error
  end

  test "only CORS origins may open a socket" do
    [allowed | _] = List.wrap(Application.get_env(:${AppNameSnake}, CORSPlug)[:origin])
    assert SocketAuth.origin?(URI.parse(allowed))
    refute SocketAuth.origin?(URI.parse("https://evil.example.com"))
  end

  test "tags: refuses a user without the tag and admits the claimed admin", %{
    access: access,
    owner: owner
  } do
    info = %{session: %{"access_token" => access}}
    assert SocketAuth.connect(%{}, socket(), info, tags: ["admin"]) == :error

    owner_access = ApiToken.issue(owner, Sessions.generate_session_token(owner))
    owner_info = %{session: %{"access_token" => owner_access}}

    {:ok, socket} = SocketAuth.connect(%{}, socket(), owner_info, tags: ["admin"])
    assert socket.assigns.current_user.id == owner.id
  end

  test "the admin API pipeline: 401 signed out, 403 without the admin tag, passes for an admin",
       %{access: access, owner: owner} do
    pipeline = fn conn ->
      conn
      |> Phoenix.Controller.put_format("json")
      |> ApiAuth.call([])
      |> then(&if(&1.halted, do: &1, else: RequireAccess.call(&1, RequireAccess.init(tag: :admin))))
    end

    assert Plug.Test.conn(:get, "/api") |> pipeline.() |> Map.get(:status) == 401

    plain = Plug.Test.conn(:get, "/api") |> Plug.Conn.put_req_header("authorization", "Bearer " <> access) |> pipeline.()
    assert plain.status == 403

    owner_access = ApiToken.issue(owner, Sessions.generate_session_token(owner))
    admin = Plug.Test.conn(:get, "/api") |> Plug.Conn.put_req_header("authorization", "Bearer " <> owner_access) |> pipeline.()
    refute admin.halted
  end
end
`;

const auth_cookie_helpers = ({
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.AuthCookieHelpers do
  @moduledoc """
  Test helpers for cookie-only sign-in: the access token is in an HttpOnly cookie, never in a body.

  ## Examples

      assert %{"data" => _} = conn |> post("/api/users/log_in", params) |> signed_in_response(200)
  """
  import ExUnit.Assertions
  import Phoenix.ConnTest, only: [json_response: 2]

  @doc "The access cookie's value on a response, or nil."
  def access_cookie(conn) do
    case conn.resp_cookies[${ApiNameCamel}.UserAuth.access_cookie()] do
      %{value: value} -> value
      _none -> nil
    end
  end

  @doc "Asserts a sign-in set the HttpOnly, Secure, Strict access cookie and kept tokens out of the body."
  def signed_in_response(conn, status) do
    cookie = conn.resp_cookies[${ApiNameCamel}.UserAuth.access_cookie()]
    assert %{value: "v4.public." <> _, http_only: true, secure: true, same_site: "Strict"} = cookie
    body = json_response(conn, status)
    refute Map.has_key?(body, "access_token")
    refute Map.has_key?(body, "token")
    body
  end
end
`;

const add_auth_api_token = (apiAppData: ApiAppData) => {
  const { AuthLibDir, AuthTestDir, AuthAppDir, ApiNameCamel } = apiAppData,
    support = join(AuthAppDir, "test/support"),
    files: FileTable = [
      [join(AuthLibDir, "accounts"), "api_token.ex", api_token_module(apiAppData)],
      [
        join(AuthLibDir, "controllers"),
        "api_token_json_controller.ex",
        api_token_controller(apiAppData),
      ],
      [AuthTestDir, "api_token_test.exs", api_token_test(apiAppData)],
      [join(AuthTestDir, "plugs"), "api_auth_test.exs", api_auth_test(apiAppData)],
      [join(AuthTestDir, "plugs"), "socket_auth_test.exs", socket_auth_test(apiAppData)],
      [support, "auth_cookie_helpers.ex", auth_cookie_helpers(apiAppData)],
    ];

  return Promise.all([
    generateFiles(files, "add_auth_api_token"),
    edit_once(
      join(support, "conn_case.ex"),
      "AuthCookieHelpers",
      /import Phoenix\.ConnTest\n/,
      (m) => `${m}      import ${ApiNameCamel}.AuthCookieHelpers\n`,
      "add_auth_api_token",
    ),
  ]).then(([written, edited]) => [...written, edited]);
};

export { add_auth_api_token };
