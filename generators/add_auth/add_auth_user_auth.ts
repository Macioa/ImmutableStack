/**
 * Writes the UserAuth module that manages sessions and tokens for requests.
 *
 * @module generators/add_auth/add_auth_user_auth
 * @example
 * ```ts
 * import { add_auth_user_auth } from "@/generators/add_auth/add_auth_user_auth";
 * add_auth_user_auth(apiAppData);
 * ```
 */
import { join } from "../../utils/path";
import { generateFile } from "..";
import { ApiAppData } from "../add_api";

const add_auth_user_auth = async ({
  AppDir,
  AppNameSnake,
  AppNameCamel,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) => {
  const apiAppName = `${AppNameSnake}_${ApiNameSnake}`,
    dir = join(AppDir || "", `${apiAppName}/lib/${AppNameSnake}_${ApiNameSnake}`),
    filename = "user_auth.ex",
    content = `defmodule ${ApiNameCamel}.UserAuth do
  @moduledoc """
  Session sign-in for the auth app: logs users in and out, loads the current user from the
  session or remember-me cookie, and guards routes and LiveViews.

  ## Examples

      plug(:fetch_current_user)
      plug(:require_authenticated_user)
      ${ApiNameCamel}.UserAuth.log_in_user(conn, user, %{"remember_me" => "true"})
  """
  use ${ApiNameCamel}, :verified_routes

  import Plug.Conn
  import Phoenix.Controller

  alias ${ApiNameCamel}.Accounts

  # Make the remember me cookie valid for 60 days.
  # If you want bump or reduce this value, also change
  # the token expiry itself in UserToken.
  @max_age 60 * 60 * 24 * 60
  @remember_me_cookie "_${apiAppName}_user_remember_me"
  @remember_me_options [
    sign: true,
    max_age: @max_age,
    same_site: "Lax",
    http_only: true,
    secure: Application.compile_env(:${apiAppName}, :secure_cookies, false)
  ]

  # The refresh (session) token travels only in this HttpOnly cookie, never in a JSON body.
  # Its path keeps it off every request but the /api/users routes that trade or revoke it.
  @refresh_cookie "_${apiAppName}_refresh"
  @refresh_cookie_defaults [http_only: true, secure: true, same_site: "Strict", path: "/api/users"]

  # The PASETO access token travels only in this HttpOnly cookie, so no JavaScript ever holds it.
  # Path / sends it to the API routes and the /socket upgrade; it lives as long as the token.
  @access_cookie "_${AppNameSnake}_access"
  @access_cookie_defaults [http_only: true, secure: true, same_site: "Strict", path: "/"]

  @doc "The access cookie's name, shared with the API apps that read it."
  def access_cookie, do: @access_cookie

  @doc "Access cookie options: the defaults, then config :${AppNameSnake}, ${ApiNameCamel}.UserAuth, access_cookie: [...]."
  def access_cookie_options do
    config = Application.get_env(:${AppNameSnake}, __MODULE__, [])[:access_cookie] || []

    @access_cookie_defaults
    |> Keyword.merge(config)
    |> Keyword.put(:max_age, ${ApiNameCamel}.Accounts.ApiToken.ttl())
  end

  @doc "Sets the HttpOnly access cookie to a PASETO token granted for the session token."
  def put_access_cookie(conn, session_token) do
    case ${ApiNameCamel}.Accounts.ApiToken.grant(session_token) do
      %{access_token: access} -> put_resp_cookie(conn, @access_cookie, access, access_cookie_options())
      _gone -> delete_access_cookie(conn)
    end
  end

  @doc "Expires the access cookie."
  def delete_access_cookie(conn),
    do: delete_resp_cookie(conn, @access_cookie, access_cookie_options())

  @doc "The access token in the access cookie, or nil."
  def access_token(conn) do
    conn = fetch_cookies(conn)
    conn.cookies[@access_cookie]
  end

  @doc "Refresh cookie options: the defaults, then config :${AppNameSnake}, ${ApiNameCamel}.UserAuth, refresh_cookie: [...]."
  def refresh_cookie_options do
    config = Application.get_env(:${AppNameSnake}, __MODULE__, [])[:refresh_cookie] || []
    @refresh_cookie_defaults |> Keyword.merge(config) |> Keyword.put(:max_age, Ithibati.Identity.Sessions.max_age())
  end

  @doc "Sets the HttpOnly refresh cookie to the session token."
  def put_refresh_cookie(conn, token), do: put_resp_cookie(conn, @refresh_cookie, token, refresh_cookie_options())

  @doc "Expires the refresh cookie."
  def delete_refresh_cookie(conn), do: delete_resp_cookie(conn, @refresh_cookie, refresh_cookie_options())

  @doc "The session token in the refresh cookie, or nil."
  def refresh_token(conn) do
    conn = fetch_cookies(conn)
    conn.cookies[@refresh_cookie]
  end

  @doc """
  Logs the user in.

  It renews the session ID and clears the whole session
  to avoid fixation attacks. See the renew_session
  function to customize this behaviour.

  It also sets a \`:live_socket_id\` key in the session,
  so LiveView sessions are identified and automatically
  disconnected on log out. The line can be safely removed
  if you are not using LiveView.
  """
  def log_in_user(conn, user, params \\\\ %{}) do
    token = Accounts.generate_user_session_token(user)
    user_return_to = get_session(conn, :user_return_to)

    conn
    |> renew_session()
    |> put_token_in_session(token)
    |> put_refresh_cookie(token)
    |> put_access_cookie(token)
    |> maybe_write_remember_me_cookie(token, params)
    |> redirect(to: user_return_to || signed_in_path(conn))
  end

  defp maybe_write_remember_me_cookie(conn, token, %{"remember_me" => "true"}) do
    put_resp_cookie(conn, @remember_me_cookie, token, @remember_me_options)
  end

  defp maybe_write_remember_me_cookie(conn, _token, _params) do
    conn
  end

  # This function renews the session ID and erases the whole
  # session to avoid fixation attacks. If there is any data
  # in the session you may want to preserve after log in/log out,
  # you must explicitly fetch the session data before clearing
  # and then immediately set it after clearing, for example:
  #
  #     defp renew_session(conn) do
  #       preferred_locale = get_session(conn, :preferred_locale)
  #
  #       conn
  #       |> configure_session(renew: true)
  #       |> clear_session()
  #       |> put_session(:preferred_locale, preferred_locale)
  #     end
  #
  defp renew_session(conn) do
    delete_csrf_token()

    conn
    |> configure_session(renew: true)
    |> clear_session()
  end

  @doc """
  Logs the user out.

  It clears all session data for safety. See renew_session.
  """
  def log_out_user(conn) do
    conn |> get_session(:user_token) |> revoke_token()
    conn |> refresh_token() |> revoke_token()

    conn
    |> renew_session()
    |> delete_refresh_cookie()
    |> delete_access_cookie()
    |> delete_resp_cookie(@remember_me_cookie)
    |> redirect(to: ~p"/")
  end

  @doc """
  Authenticates the user by looking into the session
  and remember me token.
  """
  def fetch_current_user(conn, _opts) do
    case ensure_user_token(conn) do
      {:access, user, conn} -> assign(conn, :current_user, user)
      {user_token, conn} -> assign(conn, :current_user, user_token && Accounts.get_user_by_session_token(user_token))
    end
  end

  defp ensure_user_token(conn) do
    case bearer_token(conn) do
      {:access, user} -> {:access, user, conn}
      {:ok, token} -> {token, conn}
      :error -> ensure_access_cookie(conn)
    end
  end

  # No Authorization header: the access cookie, then the browser session.
  defp ensure_access_cookie(conn) do
    case access_token(conn) do
      nil -> ensure_session_token(conn)
      access -> ["Bearer " <> access] |> access_user() |> access_or_session(conn)
    end
  end

  defp access_or_session({:access, user}, conn) when not is_nil(user), do: {:access, user, conn}
  defp access_or_session(_expired, conn), do: ensure_session_token(conn)

  # A malformed Authorization header is unauthenticated and never falls back to cookies.
  # A PASETO access token is verified by signature and expiry; a session token by its row.
  defp bearer_token(conn) do
    with ["Bearer " <> encoded] <- get_req_header(conn, "authorization"),
         false <- ${ApiNameCamel}.Accounts.ApiToken.access_token?(encoded),
         {:ok, token} <- Base.url_decode64(encoded) do
      {:ok, token}
    else
      [] -> :error
      true -> conn |> get_req_header("authorization") |> access_user()
      _invalid -> {:ok, nil}
    end
  end

  defp access_user(["Bearer " <> token]) do
    case ${ApiNameCamel}.Accounts.ApiToken.user_from_token(token) do
      %{id: id} -> {:access, ${AppNameCamel}.AuthRepo.get(${ApiNameCamel}.Accounts.User, id)}
      nil -> {:ok, nil}
    end
  end

  defp ensure_session_token(conn) do
    if token = get_session(conn, :user_token) do
      {token, conn}
    else
      conn = fetch_cookies(conn, signed: [@remember_me_cookie])

      if token = conn.cookies[@remember_me_cookie] do
        {token, put_token_in_session(conn, token)}
      else
        {nil, conn}
      end
    end
  end

  @doc """
  Handles mounting and authenticating the current_user in LiveViews.

  ## \`on_mount\` arguments

    * \`:mount_current_user\` - Assigns current_user
      to socket assigns based on user_token, or nil if
      there's no user_token or no matching user.

    * \`:ensure_authenticated\` - Authenticates the user from the session,
      and assigns the current_user to socket assigns based
      on user_token.
      Redirects to login page if there's no logged user.

    * \`:redirect_if_user_is_authenticated\` - Authenticates the user from the session.
      Redirects to signed_in_path if there's a logged user.

  ## Examples

  Use the \`on_mount\` lifecycle macro in LiveViews to mount or authenticate
  the current_user:

      defmodule ${ApiNameCamel}.PageLive do
        use ${ApiNameCamel}, :live_view

        on_mount {${ApiNameCamel}.UserAuth, :mount_current_user}
        ...
      end

  Or use the \`live_session\` of your router to invoke the on_mount callback:

      live_session :authenticated, on_mount: [{${ApiNameCamel}.UserAuth, :ensure_authenticated}] do
        live "/profile", ProfileLive, :index
      end
  """
  def on_mount(:mount_current_user, _params, session, socket) do
    {:cont, mount_current_user(socket, session)}
  end

  def on_mount(:ensure_authenticated, _params, session, socket) do
    socket = mount_current_user(socket, session)

    if socket.assigns.current_user do
      {:cont, socket}
    else
      socket =
        socket
        |> Phoenix.LiveView.put_flash(:error, "You must log in to access this page.")
        |> Phoenix.LiveView.redirect(to: ~p"/users/log_in")

      {:halt, socket}
    end
  end

  def on_mount(:redirect_if_user_is_authenticated, _params, session, socket) do
    socket = mount_current_user(socket, session)

    if socket.assigns.current_user do
      {:halt, Phoenix.LiveView.redirect(socket, to: signed_in_path(socket))}
    else
      {:cont, socket}
    end
  end

  defp mount_current_user(socket, session) do
    Phoenix.Component.assign_new(socket, :current_user, fn ->
      if user_token = session["user_token"] do
        Accounts.get_user_by_session_token(user_token)
      end
    end)
  end

  @doc """
  Used for routes that require the user to not be authenticated.
  """
  def redirect_if_user_is_authenticated(conn, _opts) do
    if conn.assigns[:current_user] do
      conn
      |> redirect(to: signed_in_path(conn))
      |> halt()
    else
      conn
    end
  end

  @doc """
  Used for routes that require the user to be authenticated.

  If you want to enforce the user email is confirmed before
  they use the application at all, here would be a good place.
  """
  def require_authenticated_user(conn, _opts) do
    if conn.assigns[:current_user] do
      conn
    else
      conn
      |> put_flash(:error, "You must log in to access this page.")
      |> maybe_store_return_to()
      |> redirect(to: ~p"/users/log_in")
      |> halt()
    end
  end

  defp put_token_in_session(conn, token) do
    conn
    |> put_session(:user_token, token)
    |> put_session(:live_socket_id, Ithibati.Web.Gate.live_socket_id(token))
  end

  # Deletes the session row and disconnects sockets opened with this token.
  defp revoke_token(nil), do: :ok

  defp revoke_token(token) do
    Accounts.delete_user_session_token(token)
    ${ApiNameCamel}.Endpoint.broadcast(Ithibati.Web.Gate.live_socket_id(token), "disconnect", %{})
  end

  defp maybe_store_return_to(%{method: "GET"} = conn) do
    put_session(conn, :user_return_to, current_path(conn))
  end

  defp maybe_store_return_to(conn), do: conn

  defp signed_in_path(_conn), do: ~p"/"

  @doc """
  Logs the user in and returns the connection (does not redirect).
  Used for JSON API endpoints: the session token goes only into the HttpOnly, Secure, Strict
  refresh cookie, never into the Phoenix session or the remember-me cookie, so rotation is
  the only way to trade it.
  """
  def log_in_user_json(conn, user, _params \\\\ %{}) do
    token = Accounts.generate_user_session_token(user)

    conn
    |> renew_session()
    |> put_refresh_cookie(token)
    |> put_access_cookie(token)
  end

  @doc """
  Trades the refresh cookie for a new session token in the same family, setting fresh refresh
  and access cookies: {:ok, conn, token} or {:error, conn, reason}.
  """
  def rotate_refresh_cookie(conn) do
    case conn |> refresh_token() |> Accounts.rotate_user_session_token() do
      {:ok, token, _user} ->
        {:ok, conn |> put_refresh_cookie(token) |> put_access_cookie(token), token}

      {:error, :rotated} -> {:error, conn, :rotated}
      _gone ->
        {:error, conn |> renew_session() |> delete_refresh_cookie() |> delete_access_cookie(),
         :unauthorized}
    end
  end

  @doc """
  Logs the user out and returns JSON (does not redirect).
  """
  def log_out_user_json(conn) do
    user_token =
      case bearer_token(conn) do
        {:ok, token} -> token
        _access_or_none -> get_session(conn, :user_token)
      end

    revoke_token(user_token)
    conn |> refresh_token() |> revoke_token()

    conn
    |> renew_session()
    |> delete_refresh_cookie()
    |> delete_access_cookie()
    |> delete_resp_cookie(@remember_me_cookie)
  end

  @doc """
  Used for API routes that require the user to be authenticated.
  Returns JSON error instead of redirecting.
  """
  def require_authenticated_user_api(conn, _opts) do
    if conn.assigns[:current_user] do
      conn
    else
      conn
      |> put_status(:unauthorized)
      |> json(%{error: "Not authenticated"})
      |> halt()
    end
  end
end`;

  return generateFile({ dir, filename, content }, "add_auth_user_auth");
};

export { add_auth_user_auth };
