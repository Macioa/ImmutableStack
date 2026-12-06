/**
 * Writes the plug that authenticates API requests for the auth app.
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

const add_auth_api_auth_plug = async ({
  WebDir,
  AppNameSnake,
  AppNameCamel,
  ApiNameCamel,
}: ApiAppData) => {
  const dir = join(WebDir || "", `lib/${AppNameSnake}_web/plugs`),
    content = `defmodule ${AppNameCamel}Web.Plugs.ApiAuth do
  @moduledoc """
  Requires a bearer token issued by the auth app: a PASETO access token,
  checked by its signature, or a session token, checked in the shared database.

  ## Examples

      pipeline :authenticated do
        plug(${AppNameCamel}Web.Plugs.ApiAuth)
      end
  """
  @behaviour Plug

  import Plug.Conn
  import Phoenix.Controller, only: [json: 2]

  alias ${ApiNameCamel}.Accounts
  alias ${ApiNameCamel}.Accounts.ApiToken

  @impl Plug
  def init(opts), do: opts

  @impl Plug
  def call(conn, _opts) do
    case conn |> get_req_header("authorization") |> bearer() |> user_from_token() do
      nil -> conn |> put_status(:unauthorized) |> json(%{error: "Not authenticated"}) |> halt()
      user -> assign(conn, :current_user, user)
    end
  end

  @doc "Returns the user for an access token or an encoded session token, or nil."
  def user_from_token(encoded) when is_binary(encoded) do
    if ApiToken.access_token?(encoded), do: ApiToken.user_from_token(encoded), else: session_user(encoded)
  end

  def user_from_token(_encoded), do: nil

  @doc "The socket id Ithibati broadcasts \\"disconnect\\" to when the token's session is revoked."
  def socket_id(token) do
    case ApiToken.access_token?(token) && ApiToken.verify(token) do
      {:ok, %{"sid" => sid}} -> sid
      _session -> token |> Base.url_decode64!() |> Ithibati.Web.Gate.live_socket_id()
    end
  end

  defp session_user(encoded) do
    case Base.url_decode64(encoded) do
      {:ok, token} -> Accounts.get_user_by_session_token(token)
      :error -> nil
    end
  end

  defp bearer(["Bearer " <> encoded]), do: encoded
  defp bearer(_headers), do: nil
end
`;

  return generateFile({ filename: "api_auth.ex", dir, content }, "add_auth_api_auth_plug");
};

export { add_auth_api_auth_plug };
