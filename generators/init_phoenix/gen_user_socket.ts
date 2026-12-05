/**
 * Writes the user_socket.ex Phoenix socket module into the web app.
 *
 * @module generators/init_phoenix/gen_user_socket
 * @example
 * ```ts
 * import { gen_user_socket } from "@/generators/init_phoenix/gen_user_socket";
 * gen_user_socket(appData, "web");
 * ```
 */
import { join } from "../../utils/path";
import { generateFile } from "..";
import { AppData } from "../../readers/get_app_data";

const gen_user_socket = async (
  { AppDir, AppNameCamel, AppNameSnake }: AppData,
  webName: string = "web",
) => {
  const filename = "user_socket.ex",
    WebDir = join(AppDir, `${AppNameSnake}_${webName}`),
    dir = join(WebDir || "", "lib/channels"),
    content = `defmodule ${AppNameCamel}Web.UserSocket do
  @moduledoc """
  The web app's Phoenix socket at /socket: accepts every connection; channels are added with
  channel/3.

  ## Examples

      channel("chat:*", ${AppNameCamel}Web.ChatChannel)
      # client: new Socket("/socket").connect()
  """
  use Phoenix.Socket

  def connect(_params, socket, _connect_info) do
    {:ok, socket}
  end

  def id(_socket), do: nil
end`;
  return generateFile({ filename, dir, content }, "gen_user_socket");
};
export { gen_user_socket };
