/**
 * Writes the auth app's OAuth2 endpoints for Swagger UI's Authorize button (a password grant and an
 * authorization code grant with PKCE, both returning the API access token) and their route tests.
 *
 * @module generators/add_auth/add_auth_swagger
 * @example
 * ```ts
 * import { add_auth_swagger } from "@/generators/add_auth/add_auth_swagger";
 * await add_auth_swagger(apiAppData);
 * ```
 */
import { join } from "../../utils/path";
import { generateFile } from "..";
import { ApiAppData } from "../add_api";

const swagger_oauth_controller = ({
  AppNameCamel,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.SwaggerOAuthController do
  @moduledoc """
  OAuth2 endpoints for Swagger UI's Authorize button, so it can call the API apps with an access
  token. The password grant signs in with email and password. The authorization code grant (with
  PKCE) signs in through a configured OAuth provider and returns a short-lived, encrypted code.

  ## Examples

      get("/oauth/authorize", SwaggerOAuthController, :authorize)
      post("/oauth/token", SwaggerOAuthController, :token)
      # POST /api/oauth/token grant_type=password&username=a@b.c&password=...
      # => {"access_token": "...", "token_type": "Bearer", "expires_in": 900}

  The bodies are built inline and declared in __openapi__/0 for mix swagger.update.

  Without PKCE there is nothing to check; with it, the verifier must hash to the challenge.
  """
  use ${ApiNameCamel}, :controller
  use ${AppNameCamel}.Utils.DeclareAuth

  alias ${ApiNameCamel}.Accounts
  alias ${ApiNameCamel}.Accounts.{ApiToken, SignInLockout, TwoFactor}

  @code_salt "swagger oauth code"
  @code_max_age 60

  @doc false
  def __openapi__,
    do: %{
      token: %{
        request: %{
          type: "object",
          required: ["grant_type"],
          properties: %{
            grant_type: %{type: "string", enum: ["password", "authorization_code"]},
            username: %{type: "string", format: "email", description: "password grant"},
            password: %{type: "string", format: "password", description: "password grant"},
            code: %{type: "string", description: "authorization_code grant"},
            redirect_uri: %{type: "string", format: "uri", description: "authorization_code grant"},
            code_verifier: %{type: "string", description: "authorization_code grant, PKCE"}
          }
        },
        responses: %{
          200 => %{
            type: "object",
            required: ~w(access_token expires_in token_type),
            properties:
              Map.put(${ApiNameCamel}.ApiSchemas.grant_properties(), :token_type, %{type: "string", enum: ["Bearer"]})
          }
        }
      }
    }

  @doc "Issues a code for a signed-in user, or sends them to an OAuth provider to sign in first."
  def authorize(conn, %{"response_type" => "code", "redirect_uri" => redirect_uri} = params) do
    case get_session(conn, :user_token) do
      nil -> sign_in_first(conn, params)
      session_token -> redirect(conn, external: code_redirect(redirect_uri, session_token, params))
    end
  end

  def authorize(conn, _params), do: oauth_error(conn, "unsupported_response_type")

  @doc """
  Finishes an authorize request that sent the user to an OAuth provider first: the provider
  callback passes the signed-in user and the /oauth/authorize URL it was told to return to,
  and the code is issued here, so no session token is kept in the Phoenix session.
  """
  def authorize_signed_in(conn, user, back) do
    params = URI.decode_query(URI.parse(back).query || "")

    case params do
      %{"response_type" => "code", "redirect_uri" => redirect_uri} ->
        token = Accounts.generate_user_session_token(user)
        redirect(conn, external: code_redirect(redirect_uri, token, params))

      _other ->
        oauth_error(conn, "unsupported_response_type")
    end
  end

  @doc "True when a return URL is this endpoint's /oauth/authorize."
  def authorize_url?(nil), do: false
  def authorize_url?(url), do: String.starts_with?(url, ${ApiNameCamel}.Endpoint.url() <> "/oauth/authorize?")

  @doc "Trades a password or an authorization code for an access token."
  @auth :public
  def token(conn, %{"grant_type" => "password", "username" => email, "password" => password}) do
    lock_keys = SignInLockout.keys(email, conn.remote_ip)

    cond do
      SignInLockout.locked?(lock_keys) ->
        oauth_error(conn, "invalid_grant", "Too many failed sign-ins. Try again later.")

      user = Accounts.get_user_by_email_and_password(email, password) ->
        password_grant(conn, user, lock_keys)

      true ->
        SignInLockout.failed(lock_keys)
        oauth_error(conn, "invalid_grant", "Invalid email or password")
    end
  end

  def token(conn, %{"grant_type" => "authorization_code", "code" => code} = params) do
    case Phoenix.Token.decrypt(${ApiNameCamel}.Endpoint, @code_salt, code, max_age: @code_max_age) do
      {:ok, claims} -> code_grant(conn, claims, params)
      {:error, _reason} -> oauth_error(conn, "invalid_grant", "Invalid or expired code")
    end
  end

  def token(conn, _params), do: oauth_error(conn, "unsupported_grant_type")

  defp password_grant(conn, %{locked_at: %DateTime{}}, _lock_keys),
    do: oauth_error(conn, "invalid_grant", "This user is locked")

  defp password_grant(conn, user, lock_keys) do
    if TwoFactor.challenge?(user) do
      two_factor_error(conn)
    else
      SignInLockout.succeeded(lock_keys)
      grant(conn, user)
    end
  end

  defp code_grant(conn, %{redirect_uri: uri, challenge: challenge, token: token}, params) do
    if uri == params["redirect_uri"] and pkce_ok?(challenge, params["code_verifier"]),
      do: conn |> json(token |> ApiToken.grant() |> ${ApiNameCamel}.ResponseBodies.bearer()),
      else: oauth_error(conn, "invalid_grant", "redirect_uri or code_verifier does not match")
  end

  defp grant(conn, user),
    do: json(conn, user |> Accounts.generate_user_session_token() |> ApiToken.grant() |> ${ApiNameCamel}.ResponseBodies.bearer())

  defp code_redirect(redirect_uri, session_token, params) do
    claims = %{redirect_uri: redirect_uri, challenge: params["code_challenge"], token: session_token}
    code = Phoenix.Token.encrypt(${ApiNameCamel}.Endpoint, @code_salt, claims)
    query = URI.encode_query(Map.reject(%{code: code, state: params["state"]}, &is_nil(elem(&1, 1))))
    redirect_uri <> if(String.contains?(redirect_uri, "?"), do: "&", else: "?") <> query
  end

  defp pkce_ok?(nil, _verifier), do: true
  defp pkce_ok?(_challenge, nil), do: false

  defp pkce_ok?(challenge, verifier),
    do: Base.url_encode64(:crypto.hash(:sha256, verifier), padding: false) == challenge

  defp sign_in_first(conn, params) do
    back = ${ApiNameCamel}.Endpoint.url() <> "/oauth/authorize?" <> URI.encode_query(params)

    case ${ApiNameCamel}.OAuth.Adapter.public_providers() do
      [] -> conn |> put_status(:bad_request) |> text("No OAuth provider is configured; use the password flow.")
      [%{name: name}] -> redirect(conn, to: provider_path(name, back))
      providers -> conn |> put_resp_content_type("text/html") |> send_resp(200, chooser(providers, back))
    end
  end

  defp provider_path(name, back), do: "/oauth/#{name}?" <> URI.encode_query(%{redirect_to: back})

  defp chooser(providers, back) do
    links =
      Enum.map_join(providers, "", fn %{name: name, label: label} ->
        ~s(<li><a href="#{provider_path(name, back)}">#{Plug.HTML.html_escape(label)}</a></li>)
      end)

    "<!doctype html><title>Sign in</title><h1>Sign in to authorize Swagger</h1><ul>#{links}</ul>"
  end

  defp two_factor_error(conn),
    do: oauth_error(conn, "invalid_grant", "Two-factor sign-in is required: use the authorization code flow")

  defp oauth_error(conn, error, description \\\\ nil) do
    conn |> put_status(:bad_request) |> json(${ApiNameCamel}.ResponseBodies.oauth_error(error, description))
  end
end
`;

const swagger_oauth_controller_test = ({
  ApiNameCamel,
  AppNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.SwaggerOAuthControllerTest do
  use ${ApiNameCamel}.ConnCase, async: false

  alias ${ApiNameCamel}.Accounts
  alias ${ApiNameCamel}.Accounts.ApiToken
  alias ${AppNameCamel}.AuthRepo, as: Repo

  @password "correct horse battery"
  @redirect "http://localhost:4000/dev/swaggerui/oauth2-redirect"
  @verifier "a-long-enough-pkce-code-verifier-for-the-swagger-ui-test"

  setup do
    :ok = Ecto.Adapters.SQL.Sandbox.checkout(Repo)
    ${ApiNameCamel}.IthibatiHelpers.claim_instance!()

    {:ok, user} =
      Accounts.register_user(%{
        email: "user#{System.unique_integer([:positive])}@example.com",
        password: @password
      })

    {:ok, user: user}
  end

  defp token(params), do: build_conn() |> post("/api/oauth/token", params) |> json_response_or_error()
  defp json_response_or_error(conn), do: {conn.status, Jason.decode!(conn.resp_body)}

  test "password grant returns a Bearer access token", %{user: user} do
    {200, body} = token(%{grant_type: "password", username: user.email, password: @password})

    assert body["token_type"] == "Bearer"
    assert ApiToken.user_from_token(body["access_token"]).id == user.id
  end

  test "password grant rejects a wrong password", %{user: user} do
    assert {400, %{"error" => "invalid_grant"}} =
             token(%{grant_type: "password", username: user.email, password: "nope"})
  end

  test "authorization code grant with PKCE", %{user: user} do
    challenge = Base.url_encode64(:crypto.hash(:sha256, @verifier), padding: false)

    params = %{
      response_type: "code",
      client_id: "swagger",
      redirect_uri: @redirect,
      state: "xyz",
      code_challenge: challenge,
      code_challenge_method: "S256"
    }

    location =
      build_conn()
      |> init_test_session(user_token: Accounts.generate_user_session_token(user))
      |> get("/oauth/authorize", params)
      |> redirected_to()

    %{"code" => code, "state" => "xyz"} = location |> URI.parse() |> Map.get(:query) |> URI.decode_query()
    exchange = %{grant_type: "authorization_code", code: code, redirect_uri: @redirect}

    assert {400, _} = token(Map.put(exchange, :code_verifier, "wrong"))
    {200, body} = token(Map.put(exchange, :code_verifier, @verifier))
    assert ApiToken.user_from_token(body["access_token"]).id == user.id
  end

  test "a provider sign-in back to /oauth/authorize gets a code without a session token", %{
    user: user
  } do
    challenge = Base.url_encode64(:crypto.hash(:sha256, @verifier), padding: false)

    back =
      ${ApiNameCamel}.Endpoint.url() <>
        "/oauth/authorize?" <>
        URI.encode_query(%{
          response_type: "code",
          redirect_uri: @redirect,
          state: "abc",
          code_challenge: challenge
        })

    assert ${ApiNameCamel}.SwaggerOAuthController.authorize_url?(back)
    refute ${ApiNameCamel}.SwaggerOAuthController.authorize_url?("http://localhost:5173/")

    conn =
      build_conn()
      |> init_test_session(%{})
      |> Phoenix.Controller.fetch_flash()
      |> ${ApiNameCamel}.SwaggerOAuthController.authorize_signed_in(user, back)

    refute get_session(conn, :user_token)

    %{"code" => code, "state" => "abc"} =
      conn |> redirected_to() |> URI.parse() |> Map.get(:query) |> URI.decode_query()

    {200, body} =
      token(%{
        grant_type: "authorization_code",
        code: code,
        redirect_uri: @redirect,
        code_verifier: @verifier
      })

    assert ApiToken.user_from_token(body["access_token"]).id == user.id
  end
end
`;

const add_auth_swagger = (apiAppData: ApiAppData) =>
  Promise.all([
    generateFile(
      {
        dir: join(apiAppData.AuthLibDir, "controllers"),
        filename: "swagger_oauth_controller.ex",
        content: swagger_oauth_controller(apiAppData),
      },
      "add_auth_swagger",
    ),
    generateFile(
      {
        dir: join(apiAppData.AuthTestDir, "controllers"),
        filename: "swagger_oauth_controller_test.exs",
        content: swagger_oauth_controller_test(apiAppData),
      },
      "add_auth_swagger",
    ),
  ]);

export { add_auth_swagger };
