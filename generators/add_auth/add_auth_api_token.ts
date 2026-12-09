/**
 * Writes the API token module, its JSON controller and their tests.
 *
 * @module generators/add_auth/add_auth_api_token
 * @example
 * ```ts
 * import { add_auth_api_token } from "@/generators/add_auth/add_auth_api_token";
 * add_auth_api_token(apiAppData);
 * ```
 */
import { join } from "../../utils/path";
import { generateFile } from "..";
import { ApiAppData } from "../add_api";

// Short-lived PASETO v4.public access tokens for API nodes. The session token stays the
// refresh token (database-backed, revocable); POST /api/users/token trades it for a new one.

const api_token_module = ({
  AppNameCamel: _AppNameCamel,
  AuthAppAtom,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.Accounts.ApiToken do
  @moduledoc """
  Short-lived PASETO v4.public access tokens for API nodes.

  The session token stays the refresh token: it lives in the database and is
  revoked on log out. An access token is signed with Ed25519 and carries the
  user's id, email and access (tag and group ids), so an API node checks it
  without any database, even one running apart from the auth app. It stays valid
  until it expires (default 15 minutes) even after its session is revoked or the
  user's access changes. Refresh it at POST /api/users/token.

  The signing seed is the api_token keys file (API_TOKEN_SIGNING_SEED),
  32 bytes in url-safe base64.

  ## Examples

      %{"access_token" => token} = ${ApiNameCamel}.Accounts.ApiToken.grant(session_token)
      ${ApiNameCamel}.Accounts.ApiToken.user_from_token(token)
  """
  alias ${ApiNameCamel}.Accounts

  @header "v4.public."

  @doc "Grants an access token for a session token, or %{} when the session is gone."
  def grant(session_token) when is_binary(session_token) do
    case Accounts.get_user_by_session_token(session_token) do
      nil -> %{}
      user -> %{access_token: issue(user, session_token), expires_in: ttl()}
    end
  end

  def grant(_session_token), do: %{}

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

  @doc "Signs an access token for the user, their access and the session it came from."
  def issue(user, session_token, now \\\\ DateTime.utc_now()) do
    access = Accounts.user_access(user)

    %{
      "sub" => to_string(user.id),
      "email" => user.email,
      "tags" => access.tags,
      "groups" => access.groups,
      "sid" => Ithibati.Web.Gate.live_socket_id(session_token),
      "iat" => DateTime.to_iso8601(now),
      "exp" => now |> DateTime.add(ttl(), :second) |> DateTime.to_iso8601()
    }
    |> Jason.encode!()
    |> sign(secret_key())
  end

  @doc "Returns the claims of a valid, unexpired access token, or :error."
  def verify(token, now \\\\ DateTime.utc_now()) do
    with {:ok, message} <- open(token, public_key()),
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

  # Pre-authentication encoding from the PASETO spec: a count, then each piece with its length.
  defp pae(pieces), do: Enum.reduce(pieces, le64(length(pieces)), &(&2 <> le64(byte_size(&1)) <> &1))
  defp le64(n), do: <<n::little-unsigned-64>>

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
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.ApiTokenJSONController do
  @moduledoc """
  Issues a signed-in user a short-lived access token for the API apps.

  ## Examples

      post("/users/token", ApiTokenJSONController, :create)
  """
  use ${ApiNameCamel}, :controller

  alias ${ApiNameCamel}.Accounts.ApiToken
  alias ${ApiNameCamel}.UserAuth

  # Bodies built inline here, declared for mix swagger.update
  @doc false
  def __openapi__,
    do: %{
      create: %{
        request: ${ApiNameCamel}.ApiSchemas.empty(),
        responses: %{
          200 => %{
            type: "object",
            required: ["access_token", "expires_in"],
            properties: ${ApiNameCamel}.ApiSchemas.grant_properties()
          }
        }
      }
    }

  @doc """
  Trades the refresh token for a fresh access token.

  A browser sends the HttpOnly refresh cookie: it is rotated, and the response sets the new one.
  A parallel refresh with an already rotated cookie answers 409 so the client retries with the
  cookie the first response set. Scripts without the cookie may still send a session token as a
  Bearer header; that token is not rotated.
  """
  def create(conn, _params) do
    case UserAuth.refresh_token(conn) do
      nil -> conn |> session_token() |> ApiToken.grant() |> answer(conn)
      _cookie -> conn |> UserAuth.rotate_refresh_cookie() |> rotated()
    end
  end

  defp rotated({:ok, conn, token}), do: token |> ApiToken.grant() |> answer(conn)
  defp rotated({:error, conn, :rotated}), do: conn |> put_status(:conflict) |> json(%{error: "Refresh token already rotated"})
  defp rotated({:error, conn, _reason}), do: answer(%{}, conn)

  defp answer(grant, conn) when map_size(grant) == 0,
    do: conn |> put_status(:unauthorized) |> json(%{error: "Not authenticated"})

  defp answer(grant, conn), do: json(conn, grant)

  defp session_token(conn) do
    case get_req_header(conn, "authorization") do
      ["Bearer " <> encoded] -> ApiToken.decode_session(encoded)
      _none -> get_session(conn, :user_token)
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
  use ${ApiNameCamel}.ConnCase, async: false

  alias Ithibati.Identity.Sessions
  alias ${ApiNameCamel}.Accounts
  alias ${ApiNameCamel}.Accounts.ApiToken
  alias ${AppNameCamel}.AuthRepo, as: Repo

  @password "correct horse battery"

  setup do
    :ok = Ecto.Adapters.SQL.Sandbox.checkout(Repo)
    ${ApiNameCamel}.IthibatiHelpers.claim_instance!()

    {:ok, user: ${ApiNameCamel}.IthibatiHelpers.register_user!(@password)}
  end

  defp bearer(token), do: put_req_header(build_conn(), "authorization", "Bearer " <> token)

  describe "PASETO v4.public" do
    # Official test vector 4-S-1 (paseto-standard/test-vectors)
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
      assert sid == Ithibati.Web.Gate.live_socket_id(session)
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
    test "log in sets the session token in an HttpOnly cookie and returns only an access token", %{user: user} do
      conn = build_conn() |> post("/api/users/log_in", %{email: user.email, password: @password})
      body = json_response(conn, 200)
      cookie = conn.resp_cookies["_${AppNameSnake}_${ApiNameSnake}_refresh"]

      refute Map.has_key?(body, "token")
      assert %{"access_token" => access, "expires_in" => 900} = body
      assert {:ok, %{"sub" => sub}} = ApiToken.verify(access)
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

      assert %{"access_token" => access} = json_response(conn, 200)
      assert ApiToken.user_from_token(access).id == user.id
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

      assert %{"access_token" => _} = json_response(conn, 200)
      assert Accounts.get_user_by_session_token(conn.resp_cookies[@cookie].value).id == user.id
      assert Accounts.get_user_by_session_token(legacy) == nil
    end

    test "with no cookie and no bearer the endpoint answers 401" do
      assert build_conn() |> post("/api/users/token") |> json_response(401)
    end

    test "an access token authenticates the auth app's own API", %{user: user} do
      %{"access_token" => access} = user |> signed_in() |> refresh() |> json_response(200)

      assert %{"data" => %{"email" => email}} =
               access |> bearer() |> get("/api/users/settings") |> json_response(200)

      assert email == user.email
    end

    test "log out revokes the cookie's session and expires the cookie", %{user: user} do
      token = signed_in(user)
      conn = build_conn() |> put_req_cookie(@cookie, token) |> delete("/api/users/log_out")

      assert conn.resp_cookies[@cookie].max_age == 0
      assert Accounts.get_user_by_session_token(token) == nil
    end
  end
end
`;

const api_auth_test = ({
  AppNameCamel,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${AppNameCamel}Web.Plugs.ApiAuthTest do
  use ExUnit.Case, async: false

  import Plug.Conn
  import Plug.Test

  alias Ithibati.Identity.Sessions
  alias ${ApiNameCamel}.Accounts
  alias ${ApiNameCamel}.Accounts.ApiToken
  alias ${AppNameCamel}Web.Plugs.ApiAuth

  setup do
    :ok = Ecto.Adapters.SQL.Sandbox.checkout(${AppNameCamel}.AuthRepo)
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
    sid = Ithibati.Web.Gate.live_socket_id(session)

    assert ApiAuth.socket_id(ApiToken.issue(user, session)) == sid
    assert ApiAuth.socket_id(Base.url_encode64(session)) == sid
  end
end
`;

const add_auth_api_token = (apiAppData: ApiAppData) =>
  Promise.all([
    generateFile(
      {
        dir: join(apiAppData.AuthLibDir, "accounts"),
        filename: "api_token.ex",
        content: api_token_module(apiAppData),
      },
      "add_auth_api_token",
    ),
    generateFile(
      {
        dir: join(apiAppData.AuthLibDir, "controllers"),
        filename: "api_token_json_controller.ex",
        content: api_token_controller(apiAppData),
      },
      "add_auth_api_token",
    ),
    generateFile(
      {
        dir: apiAppData.AuthTestDir,
        filename: "api_token_test.exs",
        content: api_token_test(apiAppData),
      },
      "add_auth_api_token",
    ),
    generateFile(
      {
        dir: join(apiAppData.WebDir || "", `test/${apiAppData.AppNameSnake}_web/plugs`),
        filename: "api_auth_test.exs",
        content: api_auth_test(apiAppData),
      },
      "add_auth_api_token",
    ),
  ]);

export { add_auth_api_token };
