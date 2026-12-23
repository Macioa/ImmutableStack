/**
 * Writes the auth app's request and socket sign-in: the ApiAuth plug (the HttpOnly access cookie
 * or a bearer header), the read-only session store that hands /socket that cookie, and SocketAuth,
 * which every app's socket uses to connect.
 *
 * @module generators/add_auth/add_auth_api_auth_plug
 * @example
 * ```ts
 * import { add_auth_api_auth_plug } from "@/generators/add_auth/add_auth_api_auth_plug";
 * add_auth_api_auth_plug(apiAppData);
 * ```
 */
import { join } from "../../utils/path";
import { generateFile } from "..";
import { ApiAppData } from "../add_api";

const api_auth = ({
  AppNameCamel: _AppNameCamel,
  ApiNameCamel,
}: Pick<
  ApiAppData,
  "AppNameCamel" | "ApiNameCamel"
>) => `defmodule ${ApiNameCamel}.Plugs.ApiAuth do
  @moduledoc """
  Requires a token issued by the auth app: the HttpOnly access cookie browsers and the mobile
  app send, or a bearer header for API clients. A PASETO access token is checked by its
  signature, a session token in the shared database. The access token's signed account
  claim is assigned as :token_account for \`Plugs.CurrentAccount\`.

  ## Examples

      pipeline :authenticated do
        plug(${ApiNameCamel}.Plugs.ApiAuth)
      end
  """
  @behaviour Plug

  import Plug.Conn
  import Phoenix.Controller, only: [json: 2]

  alias Ithibati.Web.Gate

  alias ${ApiNameCamel}.Accounts
  alias ${ApiNameCamel}.Accounts.ApiToken

  alias ImmSpecNSwag.ImmErrorBody, as: ErrorBody

  @impl Plug
  def init(opts), do: opts

  @impl Plug
  def call(conn, _opts) do
    token = request_token(conn)

    case user_from_token(token) do
      nil -> conn |> put_status(:unauthorized) |> json(ErrorBody.error("Not authenticated")) |> halt()
      user -> conn |> assign(:current_user, user) |> assign(:token_account, token_account(token))
    end
  end

  @doc "The {account_id, scope} an access token was signed for, or nil (session tokens carry none)."
  def token_account(token) when is_binary(token),
    do: if(ApiToken.access_token?(token), do: ApiToken.account_from_token(token))

  def token_account(_token), do: nil

  @doc "Returns the user for an access token or an encoded session token, or nil."
  def user_from_token(encoded) when is_binary(encoded) do
    if ApiToken.access_token?(encoded),
      do: ApiToken.user_from_token(encoded),
      else: session_user(encoded)
  end

  def user_from_token(_encoded), do: nil

  @doc "The socket id Ithibati broadcasts \\"disconnect\\" to when the token's session is revoked."
  def socket_id(token) do
    case ApiToken.access_token?(token) && ApiToken.verify(token) do
      {:ok, %{"sid" => sid}} -> sid
      _session -> token |> Base.url_decode64!() |> Gate.live_socket_id()
    end
  end

  defp session_user(encoded) do
    case ApiToken.decode_session(encoded) do
      nil -> nil
      token -> Accounts.get_user_by_session_token(token)
    end
  end

  defp request_token(conn) do
    case get_req_header(conn, "authorization") do
      ["Bearer " <> encoded] -> encoded
      _none -> conn |> fetch_cookies() |> Map.get(:cookies) |> Map.get(${ApiNameCamel}.UserAuth.access_cookie())
    end
  end
end
`;

const access_cookie_store = ({
  AppNameSnake,
  ApiNameCamel,
}: Pick<
  ApiAppData,
  "AppNameSnake" | "ApiNameCamel"
>) => `defmodule ${ApiNameCamel}.Plugs.AccessCookieStore do
  @moduledoc """
  A read-only Plug.Session store that hands the socket the HttpOnly access cookie, so
  /socket authenticates from the cookie with no token in JavaScript. Phoenix reads a socket's
  cookies only through a session store; this one returns the raw cookie value unchanged.

  ## Examples

      socket("/socket", MyAppWeb.UserSocket,
        websocket: [
          check_csrf: false,
          connect_info: [session: [store: ${ApiNameCamel}.Plugs.AccessCookieStore, key: "_${AppNameSnake}_access"]]
        ]
      )
  """
  @behaviour Plug.Session.Store

  @impl true
  def init(opts), do: opts

  @impl true
  def get(_conn, cookie, _opts), do: {nil, %{"access_token" => cookie}}

  @impl true
  def put(_conn, _sid, _session, _opts), do: nil

  @impl true
  def delete(_conn, _sid, _opts), do: :ok
end
`;

const socket_auth = ({
  AppNameSnake,
  ApiNameCamel,
}: Pick<
  ApiAppData,
  "AppNameSnake" | "ApiNameCamel"
>) => `defmodule ${ApiNameCamel}.SocketAuth do
  @moduledoc """
  Cookie sign-in for every app's /socket: the endpoint options read the HttpOnly access cookie
  through a read-only session store and only allow CORS origins (the cookie carries no CSRF
  token), and connect/3 refuses a socket without a signed-in user. API clients may pass a
  token param instead.

  ## Examples

      socket("/socket", MyAppWeb.UserSocket, ${ApiNameCamel}.SocketAuth.socket_options())

      def connect(params, socket, connect_info),
        do: ${ApiNameCamel}.SocketAuth.connect(params, socket, connect_info)

      def id(socket), do: ${ApiNameCamel}.SocketAuth.id(socket)

      def connect(params, socket, connect_info),
        do: ${ApiNameCamel}.SocketAuth.connect(params, socket, connect_info, tags: ["admin"])
  """
  alias ${ApiNameCamel}.Plugs.ApiAuth

  @doc "Websocket options that hand connect/3 the access cookie and check the origin."
  def socket_options do
    [
      websocket: [
        check_csrf: false,
        check_origin: {__MODULE__, :origin?, []},
        connect_info: [
          session: [store: ${ApiNameCamel}.Plugs.AccessCookieStore, key: ${ApiNameCamel}.UserAuth.access_cookie()]
        ]
      ],
      longpoll: false
    ]
  end

  @doc "True when a socket's Origin is one of the CORS origins (read at runtime)."
  def origin?(%URI{scheme: scheme, host: host, port: port}),
    do: URI.to_string(%URI{scheme: scheme, host: host, port: port}) in origins()

  @doc """
  Assigns the signed-in user and token, or refuses the socket. With tags: or groups:, the user
  must also hold one of them, as ${ApiNameCamel}.Plugs.RequireAccess checks for routes. The account the
  access token is signed for is assigned for the channels while the user is still a member of it; the
  client sends none.
  """
  def connect(params, socket, connect_info, opts \\\\ []) do
    token = token(connect_info, params)
    user = ApiAuth.user_from_token(token)

    with %{} <- user,
         true <- allowed?(user, opts),
         {:ok, socket} <- assign_account(socket, ApiAuth.token_account(token), user) do
      {:ok, socket |> Phoenix.Socket.assign(:current_user, user) |> Phoenix.Socket.assign(:token, token)}
    else
      _refused -> :error
    end
  end

  @doc "Ithibati broadcasts \\"disconnect\\" to this id when the session is revoked or expires."
  def id(%{assigns: %{token: token}}), do: ApiAuth.socket_id(token)
  def id(_socket), do: nil

  defp assign_account(socket, nil, _user), do: {:ok, socket}

  defp assign_account(socket, {id, _scope}, user) do
    with true <- ${ApiNameCamel}.Accounts.account_member?(id, user),
         do: {:ok, Phoenix.Socket.assign(socket, :account_id, id)}
  end

  defp allowed?(_user, []), do: true

  defp allowed?(user, opts),
    do: ${ApiNameCamel}.Accounts.user_has_access?(user, opts[:tags] || [], opts[:groups] || [])

  defp token(%{session: %{"access_token" => token}}, _params) when is_binary(token), do: token
  defp token(_connect_info, params), do: params["token"]

  defp origins, do: List.wrap(Application.get_env(:${AppNameSnake}, CORSPlug)[:origin])
end
`;

const add_auth_api_auth_plug = async (apiAppData: ApiAppData) => {
  const { AppDir, AppNameSnake, ApiNameSnake } = apiAppData,
    apiAppName = `${AppNameSnake}_${ApiNameSnake}`,
    dir = join(AppDir || "", `${apiAppName}/lib/${apiAppName}/plugs`),
    files: [string, string][] = [
      ["api_auth.ex", api_auth(apiAppData)],
      ["access_cookie_store.ex", access_cookie_store(apiAppData)],
      ["socket_auth.ex", socket_auth(apiAppData)],
    ];

  return Promise.all(
    files.map(([filename, content]) =>
      generateFile({ filename, dir, content }, "add_auth_api_auth_plug"),
    ),
  );
};

export { add_auth_api_auth_plug, api_auth };
