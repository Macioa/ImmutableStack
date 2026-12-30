/**
 * Writes the OAuth controller that runs the provider sign-in and callback flow.
 *
 * @module generators/add_auth/add_auth_oauth_controller
 * @example
 * ```ts
 * import { add_auth_oauth_controller } from "@/generators/add_auth/add_auth_oauth_controller";
 * add_auth_oauth_controller(apiAppData);
 * ```
 */
import { join } from "../../utils/path";
import { generateFiles } from "..";
import { ApiAppData } from "../add_api";

const oauth_redirect_test = ({
  AppNameCamel,
  ApiNameCamel,
}: ApiAppData) => `defmodule ${ApiNameCamel}.OAuthRedirectTest do
  @moduledoc "Provider sign-in only ever returns to, or messages, the UI or the API docs."
  use ${ApiNameCamel}.ConnCase, async: false

  import ${ApiNameCamel}.AuthTestHelpers

  alias ${ApiNameCamel}.Accounts.OAuthAccounts
  alias ${ApiNameCamel}.Admin.Locks
  alias ${ApiNameCamel}.{Endpoint, IthibatiHelpers, UIUrl}

  alias Ecto.Adapters.SQL.Sandbox

  @outside [
    "http://evil.test/x",
    "//evil.test",
    "https://evil.test/oauth/authorize?x=1",
    "javascript:alert(1)"
  ]

  setup %{conn: conn} do
    :ok = Sandbox.checkout(${AppNameCamel}.AuthRepo)
    Sandbox.mode(${AppNameCamel}.AuthRepo, {:shared, self()})
    IthibatiHelpers.claim_instance!()
    user = user()
    stub_provider(user.email)
    profile = %{"id" => "7", "email" => user.email}
    {:ok, _} = OAuthAccounts.link(user, "github", profile, %{"access_token" => "t"})
    {:ok, user: user, ui: UIUrl.origin(conn)}
  end

  defp started(params), do: build_conn() |> get("/oauth/github", params) |> recycle()

  defp target(html),
    do: ~r/targetOrigin = "([^"]*)"/ |> Regex.run(html) |> List.last() |> URI.parse()

  for address <- @outside do
    test "to #{address} is ignored", %{ui: ui} do
      asked = %{redirect_to: unquote(address)}
      assert provider_sign_in(%{}, started(asked)) |> redirected_to() == "/"
      assert asked |> provider_sign_in(started(%{})) |> redirected_to() == "/"

      popup = provider_sign_in(%{}, started(Map.put(asked, :popup, "true"))).resp_body
      assert target(popup) == URI.parse(ui)
      refute popup =~ "evil.test"
    end
  end

  test "an address that is no text is ignored" do
    assert provider_sign_in(%{}, started(%{redirect_to: %{a: "b"}})) |> redirected_to() == "/"
  end

  test "an outside address does not leave an earlier one in place", %{ui: ui} do
    conn = started(%{redirect_to: ui <> "/ui/"}) |> get("/oauth/github", %{redirect_to: "//x"})
    assert provider_sign_in(%{}, recycle(conn)) |> redirected_to() == "/"
  end

  test "a locked user's reason goes to the UI alone", %{user: user, ui: ui} do
    {:ok, _} = Locks.lock_user(user.id, by(app_admin(), reason: "Spam"))
    asked = started(%{redirect_to: "http://evil.test/x", popup: "true"})
    popup = provider_sign_in(%{}, asked).resp_body
    assert popup =~ "Spam"
    assert String.replace(popup, "\\\\/", "/") =~ ui
    refute popup =~ "evil.test"
  end

  test "the UI's own address is returned to and messaged", %{ui: ui} do
    back = ui <> "/ui/"
    assert provider_sign_in(%{}, started(%{redirect_to: back})) |> redirected_to() == back
    popup = provider_sign_in(%{}, started(%{redirect_to: back, popup: "true"})).resp_body
    assert target(popup) == URI.parse(ui)
  end

  test "a sign-in that fails returns to the UI too", %{ui: ui} do
    conn = started(%{redirect_to: ui <> "/ui/"})
    failed = get(conn, "/oauth/github/callback", %{code: "c", state: "wrong"})
    assert redirected_to(failed) == ui <> "/ui/"
  end

  test "the API docs' sign-in is still taken" do
    back = Endpoint.url() <> "/oauth/authorize?client_id=swagger"
    conn = get(build_conn(), "/oauth/github", %{redirect_to: back})
    assert Plug.Conn.get_session(conn, :oauth_redirect_to) == back
  end
end
`;

const add_auth_oauth_controller = async (appData: ApiAppData) => {
  const { AppDir, AppNameSnake, ApiNameSnake, ApiNameCamel, AuthTestDir } = appData,
    apiAppName = `${AppNameSnake}_${ApiNameSnake}`,
    dir = join(AppDir || "", `${apiAppName}/lib/${AppNameSnake}_${ApiNameSnake}/controllers`),
    filename = "oauth_controller.ex",
    content = `defmodule ${ApiNameCamel}.OAuthController do
  @moduledoc """
  Signs in through OAuth providers: lists the enabled ones, sends the user to a provider and
  handles its callback.

  ## Examples

      get("/oauth/providers", OAuthController, :providers)
      get("/oauth/:provider", OAuthController, :initiate)
      get("/oauth/:provider/callback", OAuthController, :callback)

  The bodies are built inline and declared in __openapi__/0 for mix swagger.update.

  A callback either links from the account page, signs in to a linked account, or starts a
  new sign-up that still needs the person to choose the account's email. The result is
  handed to the window that opened the popup, which then closes.
  """
  use ${ApiNameCamel}, :controller
  use ImmSpecNSwag.DeclareAuth

  alias ${ApiNameCamel}.Accounts.{Appeals, OAuthAccounts}
  alias ${ApiNameCamel}.OAuth.Adapter
  alias ${ApiNameCamel}.{SwaggerOAuthController, UIUrl, UserAuth}

  require Logger

  @doc false
  def __openapi__,
    do: %{
      providers: %{
        responses: %{
          200 => %{
            type: "object",
            required: ["data"],
            properties: %{
              data: %{
                type: "array",
                items: %{
                  type: "object",
                  required: ["name", "label"],
                  properties: %{name: %{type: "string"}, label: %{type: "string"}}
                }
              }
            }
          }
        }
      }
    }

  @doc """
  Lists the providers whose keys are configured, so the UI only shows those buttons.
  """
  @auth :public
  def providers(conn, _params), do: json(conn, ${ApiNameCamel}.ResponseBodies.data(Adapter.public_providers()))

  @doc """
  Initiates OAuth flow by redirecting to provider's authorization URL.
  Accepts optional \`redirect_to\` query parameter to redirect back after successful auth. Only the
  UI's own addresses and the API docs' sign-in are taken, any other is ignored.
  Providers without keys are refused, as if they did not exist.
  """
  def initiate(conn, %{"provider" => provider}) do
    case Adapter.fetch_provider(provider) do
      {:ok, spec} -> initiate_flow(conn, spec)
      {:error, :provider_not_configured} -> provider_unavailable(conn)
    end
  end

  def initiate(conn, _params), do: provider_unavailable(conn)

  defp initiate_flow(conn, spec) do
    provider = to_string(spec.name)
    redirect_uri = oauth_callback_url(provider)
    redirect_to = own_address(conn.params["redirect_to"])
    is_popup = conn.params["popup"] == "true" || conn.query_params["popup"] == "true"

    conn =
      conn
      |> put_session(:oauth_redirect_to, redirect_to)
      |> maybe_put_session(:oauth_popup, is_popup && true)
      |> put_session(:oauth_link, conn.params["link"])

    case Adapter.authorization_url(spec, redirect_uri) do
      {:ok, url} ->
        if is_popup do
          conn
          |> put_resp_content_type("text/html")
          |> send_resp(200, """
          <!DOCTYPE html>
          <html>
          <head>
            <title>Redirecting...</title>
            <meta http-equiv="refresh" content="0;url=#{url}">
            <script>
              (function() {
                try {
                  window.name = "oauth_popup";
                  try {
                    sessionStorage.setItem("oauth_popup", "true");
                  } catch(e) {}
                  window.location.replace(#{inspect(url)});
                } catch(e) {
                  window.location.href = #{inspect(url)};
                }
              })();
            </script>
          </head>
          <body>
            <p>Redirecting to #{spec.label}...</p>
            <noscript>
              <meta http-equiv="refresh" content="0;url=#{url}">
            </noscript>
          </body>
          </html>
          """)
        else
          redirect(conn, external: url)
        end

      {:error, _changeset} ->
        conn
        |> put_flash(:error, "Failed to initiate OAuth flow")
        |> redirect(to: ~p"/users/log_in")
    end
  end

  defp provider_unavailable(conn) do
    conn
    |> put_flash(:error, "This sign in provider is not available")
    |> redirect(to: ~p"/users/log_in")
  end

  @doc """
  Handles OAuth callback from provider.
  Validates state, exchanges code for token, and creates/updates user.
  """
  def callback(conn, %{"provider" => provider, "code" => code, "state" => state}) do
    case Adapter.fetch_provider(provider) do
      {:ok, spec} -> complete_flow(conn, spec, code, state)
      {:error, :provider_not_configured} -> provider_unavailable(conn)
    end
  end

  def callback(conn, %{"error" => error}) do
    conn
    |> put_flash(:error, "OAuth error: #{error}")
    |> redirect(to: ~p"/users/log_in")
  end

  def callback(conn, _params) do
    conn
    |> put_flash(:error, "Missing OAuth parameters")
    |> redirect(to: ~p"/users/log_in")
  end

  defp complete_flow(conn, spec, code, state) do
    provider = to_string(spec.name)
    redirect_uri = oauth_callback_url(provider)

    is_popup =
      get_session(conn, :oauth_popup) == true ||
        conn.params["popup"] == "true" ||
        conn.query_params["popup"] == "true"

    result =
      with :ok <- Adapter.validate_state(spec, state) |> log_step("validate_state"),
           {:ok, token_data} <-
             Adapter.exchange_code(spec, code, state, redirect_uri) |> log_step("exchange_code"),
           {:ok, user_info} <-
             Adapter.get_user_info(spec, token_data["access_token"]) |> log_step("get_user_info"),
           :ok <- require_provider_id(user_info) do
        resolve(conn, spec, user_info, token_data)
      else
        :error ->
          Logger.error("OAuth callback failed: Invalid or expired OAuth state")
          {:error, "Invalid or expired OAuth state"}

        {:error, reason} ->
          Logger.error("OAuth callback failed: #{inspect(reason)}")
          {:error, reason}
      end

    result = swagger_return(result, get_session(conn, :oauth_redirect_to))

    case result do
      {:swagger, user, back} ->
        ${ApiNameCamel}.SwaggerOAuthController.authorize_signed_in(conn, user, back)

      {:pending, pending, email} ->
        popup_message(conn, %{
          type: "oauth_signup",
          pending: pending,
          email: email,
          provider: spec.label,
          verify: OAuthAccounts.email_verification_required?()
        })

      {:linked, _user} ->
        popup_message(conn, %{type: "oauth_linked", provider: spec.label})

      {:user_locked, user} ->
        refuse_locked(conn, user, is_popup)

      {:error, :linked_to_another_user} ->
        popup_message(conn, %{
          type: "oauth_error",
          error: "That #{spec.label} account is already linked to another user."
        })

      {:ok, user} ->
        redirect_to = get_session(conn, :oauth_redirect_to)

        conn =
          conn
          |> put_flash(:info, "Successfully authenticated with #{spec.label}")
          |> assign(:oauth_redirect_to, redirect_to)
          |> assign(:oauth_is_popup, is_popup)
          |> maybe_put_session(:user_return_to, redirect_to)
          |> maybe_put_session(:oauth_popup, is_popup && true)

        conn = UserAuth.log_in_user_json(conn, user, %{})

        redirect_to = conn.assigns[:oauth_redirect_to]
        is_popup = conn.assigns[:oauth_is_popup] || false

        conn =
          conn
          |> maybe_put_session(:oauth_popup, is_popup && true)
          |> maybe_put_session(:user_return_to, redirect_to)

        is_popup_final =
          is_popup ||
            get_session(conn, :oauth_popup) == true ||
            conn.params["popup"] == "true" ||
            conn.query_params["popup"] == "true" ||
            (redirect_to && String.contains?(redirect_to, "localhost:5173"))

        if is_popup_final do
          ui_origin = ui_origin(redirect_to, conn)

          conn
          |> put_resp_content_type("text/html")
          |> send_resp(200, """
          <!DOCTYPE html>
          <html>
          <head>
            <title>Authentication Successful</title>
            <style>
              body {
                font-family: Arial, sans-serif;
                display: flex;
                justify-content: center;
                align-items: center;
                height: 100vh;
                margin: 0;
                background: #f5f5f5;
              }
              .container {
                text-align: center;
                background: white;
                padding: 40px;
                border-radius: 8px;
                box-shadow: 0 2px 10px rgba(0,0,0,0.1);
              }
              h1 {
                color: #28a745;
                margin-bottom: 20px;
              }
            </style>
          </head>
          <body>
            <div class="container">
              <h1>✓ Authentication Successful</h1>
              <p>Closing window...</p>
            </div>
            <script>
              (function() {
                window.name = "oauth_popup";
                try {
                  sessionStorage.setItem("oauth_popup", "true");
                } catch(e) {}

                var targetOrigin = "#{ui_origin}";
                var authApiUrl = "#{${ApiNameCamel}.Endpoint.url()}/api";

                fetch(authApiUrl + "/users/settings", {
                  method: "GET",
                  credentials: "include",
                  headers: {
                    "Content-Type": "application/json"
                  }
                })
                .then(function(response) {
                  if (!response.ok) {
                    throw new Error("Failed to fetch user: " + response.status);
                  }
                  return response.json();
                })
                .then(function(data) {
                  var messageSent = false;
                  var messageData = {
                    type: "oauth_success",
                    userData: data
                  };

                  try {
                    if (window.opener && !window.opener.closed) {
                      window.opener.postMessage(messageData, targetOrigin);
                      messageSent = true;
                    } else if (window.opener === null) {
                      try {
                        window.opener.postMessage(messageData, targetOrigin);
                        messageSent = true;
                      } catch (e) {}
                    }
                  } catch (e) {}

                  if (!messageSent && window.opener) {
                    try {
                      window.opener.postMessage(messageData, "*");
                      messageSent = true;
                    } catch (e) {
                      try {
                        for (var i = 0; i < window.length; i++) {
                          try {
                            var win = window[i];
                            if (win && win !== window && win.location && win.location.origin === targetOrigin) {
                              win.postMessage(messageData, "*");
                              messageSent = true;
                              break;
                            }
                          } catch (e) {}
                        }
                      } catch (e) {}
                    }
                  }

                  if (!messageSent && window.parent && window.parent !== window) {
                    try {
                      window.parent.postMessage(messageData, targetOrigin);
                      messageSent = true;
                    } catch (e) {}
                  }

                  if (!messageSent && window.top && window.top !== window) {
                    try {
                      window.top.postMessage(messageData, targetOrigin);
                      messageSent = true;
                    } catch (e) {}
                  }

                  if (!messageSent) {
                    var openerRef = null;
                    try {
                      if (window.opener && !window.opener.closed) {
                        openerRef = window.opener;
                      } else if (window.top && window.top.opener && !window.top.opener.closed) {
                        openerRef = window.top.opener;
                      }
                    } catch (e) {}

                    if (openerRef) {
                      var encodedData = encodeURIComponent(JSON.stringify(messageData));
                      var redirectUrl = targetOrigin + "/ui/?oauth_success=" + encodedData;
                      try {
                        openerRef.location.href = redirectUrl;
                        messageSent = true;
                      } catch (e) {
                        try {
                          openerRef.location.replace(redirectUrl);
                          messageSent = true;
                        } catch (e2) {}
                      }
                    } else {
                      try {
                        var channel = new BroadcastChannel('oauth_success');
                        channel.postMessage(messageData);
                        channel.close();
                        messageSent = true;
                      } catch (e) {}
                    }
                  }

                  setTimeout(function() {
                    if (!messageSent && window.opener && !window.opener.closed) {
                      try {
                        var encodedData = encodeURIComponent(JSON.stringify(messageData));
                        var redirectUrl = targetOrigin + "/ui/?oauth_success=" + encodedData;
                        window.opener.location.href = redirectUrl;
                        messageSent = true;
                      } catch (e) {}
                    }

                    if (messageSent) {
                      setTimeout(function() {
                        try {
                          window.close();
                        } catch (e) {}
                      }, 500);
                    } else {
                      try {
                        window.close();
                      } catch (e) {}
                    }
                  }, 2000);
                })
                .catch(function(error) {
                  var errorMessage = {
                    type: "oauth_success",
                    userData: null,
                    error: "Failed to fetch user data: " + error.message
                  };

                  if (window.opener && !window.opener.closed) {
                    try {
                      window.opener.postMessage(errorMessage, targetOrigin);
                    } catch (e) {}
                  }

                  setTimeout(function() {
                    try {
                      window.close();
                    } catch (e) {}
                  }, 500);
                });
              })();
            </script>
          </body>
          </html>
          """)
        else
          return_to(conn, get_session(conn, :user_return_to) || redirect_to || ~p"/")
        end

      {:error, reason} ->
        if is_popup do
          conn
          |> put_resp_content_type("text/html")
          |> send_resp(200, """
          <!DOCTYPE html>
          <html>
          <head>
            <title>Authentication Failed</title>
            <style>
              body {
                font-family: Arial, sans-serif;
                display: flex;
                justify-content: center;
                align-items: center;
                height: 100vh;
                margin: 0;
                background: #f5f5f5;
              }
              .container {
                text-align: center;
                background: white;
                padding: 40px;
                border-radius: 8px;
                box-shadow: 0 2px 10px rgba(0,0,0,0.1);
              }
              h1 {
                color: #dc3545;
                margin-bottom: 20px;
              }
            </style>
          </head>
          <body>
            <div class="container">
              <h1>✗ Authentication Failed</h1>
              <p>#{inspect(reason)}</p>
              <p>You can close this window now.</p>
            </div>
            <script>
              if (window.opener) {
                window.opener.postMessage("oauth_error", "#{${ApiNameCamel}.Endpoint.url()}");
                setTimeout(function() {
                  window.close();
                }, 2000);
              } else {
                setTimeout(function() {
                  window.close();
                }, 3000);
              }
            </script>
          </body>
          </html>
          """)
        else
          conn
          |> put_flash(:error, "OAuth authentication failed: #{inspect(reason)}")
          |> return_to(get_session(conn, :oauth_redirect_to) || ~p"/users/log_in")
        end
    end
  end

  defp own_address(url) when is_binary(url) do
    if UIUrl.allowed?(url) or SwaggerOAuthController.authorize_url?(url), do: url
  end

  defp own_address(_url), do: nil

  defp return_to(conn, "/" <> _ = path), do: redirect(conn, to: path)
  defp return_to(conn, url), do: redirect(conn, external: url)

  defp maybe_put_session(conn, _key, nil), do: conn
  defp maybe_put_session(conn, _key, false), do: conn

  defp maybe_put_session(conn, key, value) when is_binary(value),
    do: put_session(conn, key, value)

  defp maybe_put_session(conn, key, true), do: put_session(conn, key, true)
  defp maybe_put_session(conn, _key, _value), do: conn

  defp log_step({:ok, result}, step_name) do
    Logger.debug("OAuth step '#{step_name}' succeeded")
    {:ok, result}
  end

  defp log_step({:error, reason}, step_name) do
    Logger.error("OAuth step '#{step_name}' failed: #{inspect(reason)}")
    {:error, reason}
  end

  defp log_step(:ok, step_name) do
    Logger.debug("OAuth step '#{step_name}' succeeded")
    :ok
  end

  defp log_step(:error, step_name) do
    Logger.error("OAuth step '#{step_name}' failed")
    :error
  end

  defp require_provider_id(user_info) do
    if OAuthAccounts.provider_user_id(user_info) == "",
      do: {:error, "Provider user ID not provided by OAuth provider"},
      else: :ok
  end

  defp resolve(conn, spec, user_info, token_data) do
    provider_user_id = OAuthAccounts.provider_user_id(user_info)

    case {OAuthAccounts.link_user(get_session(conn, :oauth_link)),
          OAuthAccounts.user_for(spec.name, provider_user_id)} do
      {{:ok, user}, _linked} ->
        with {:ok, _token} <- OAuthAccounts.link(user, spec.name, user_info, token_data),
             do: {:linked, user}

      {:error, nil} ->
        {:pending, OAuthAccounts.pending(spec.name, user_info, token_data),
         OAuthAccounts.provider_email(user_info)}

      {:error, %{locked_at: %DateTime{}} = user} ->
        {:user_locked, user}

      {:error, user} ->
        with {:ok, _token} <- OAuthAccounts.link(user, spec.name, user_info, token_data),
             do: {:ok, user}
    end
  end

  defp refuse_locked(conn, user, popup?) do
    body = user |> Appeals.locked() |> ${ApiNameCamel}.ResponseBodies.user_locked()

    if popup?,
      do: popup_message(conn, Map.put(body, :type, "oauth_locked")),
      else: redirect(conn, external: ${ApiNameCamel}.UIUrl.origin(conn) <> fragment_no_server_logs(body))
  end

  defp fragment_no_server_logs(body),
    do: "/#locked=" <> (body |> Jason.encode!() |> Base.url_encode64(padding: false))

  defp popup_message(conn, payload) do
    origin = ui_origin(get_session(conn, :oauth_redirect_to), conn)

    conn
    |> delete_session(:oauth_link)
    |> put_resp_content_type("text/html")
    |> send_resp(200, """
    <!DOCTYPE html>
    <html>
    <head><title>Continue in the app</title></head>
    <body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#0d0d1a;color:#e6fbff;font-family:sans-serif">
      <p>Continue in the app window...</p>
      <script>
        if (window.opener) window.opener.postMessage(#{Jason.encode!(payload, escape: :html_safe)}, #{Jason.encode!(origin, escape: :html_safe)});
        setTimeout(function () { window.close(); }, 300);
      </script>
    </body>
    </html>
    """)
  end

  defp ui_origin(nil, conn), do: ${ApiNameCamel}.UIUrl.origin(conn)

  defp ui_origin(redirect_to, _conn) do
    %URI{scheme: scheme, host: host, port: port} = URI.parse(redirect_to)
    "#{scheme}://#{host}:#{port}"
  end

  defp oauth_callback_url(provider, params \\\\ %{}) do
    base_url = "#{${ApiNameCamel}.Endpoint.url()}/oauth/#{provider}/callback"

    if map_size(params) > 0 do
      "#{base_url}?#{URI.encode_query(params)}"
    else
      base_url
    end
  end

  defp swagger_return({:ok, user} = result, back),
    do: if(${ApiNameCamel}.SwaggerOAuthController.authorize_url?(back), do: {:swagger, user, back}, else: result)

  defp swagger_return(result, _back), do: result
end
`;

  return generateFiles(
    [
      [dir, filename, content],
      [AuthTestDir, "oauth_redirect_test.exs", oauth_redirect_test(appData)],
    ],
    "add_auth_oauth_controller",
  );
};

export { add_auth_oauth_controller };
