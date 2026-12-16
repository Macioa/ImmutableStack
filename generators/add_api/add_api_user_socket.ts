/**
 * Writes the API app's user socket module for Phoenix channels.
 *
 * @module generators/add_api/add_api_user_socket
 * @example
 * ```ts
 * import { add_api_user_socket } from "@/generators/add_api/add_api_user_socket";
 * add_api_user_socket(apiAppData);
 * ```
 */
import { join } from "../../utils/path";
import { generateFile } from "..";
import { ApiAppData } from "./add_api_endpoint";
import { api_paths } from "./api_paths";

const add_api_user_socket = async ({
  AppDir,
  AppNameSnake,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) => {
  const filename = "user_socket.ex",
    { appDir } = api_paths({ AppDir, AppNameSnake, ApiNameSnake }),
    dir = join(appDir, "lib", "channels"),
    content = `defmodule ${ApiNameCamel}.UserSocket do
  @moduledoc """
  The API app's Phoenix socket at /socket: accepts every connection; channels are added with
  channel/3.

  ## Examples

      channel("chat:*", ${ApiNameCamel}.ChatChannel)
  """
  use Phoenix.Socket

  def connect(_params, socket, _connect_info) do
    {:ok, socket}
  end

  def id(_socket), do: nil
end`;
  return generateFile({ filename, dir, content }, "add_api_user_socket");
};

export { add_api_user_socket };
