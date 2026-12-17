/**
 * Writes the status_controller.ex health check controller into the web app.
 *
 * @module generators/init_phoenix/gen_status_controller
 * @example
 * ```ts
 * import { gen_status_controller } from "@/generators/init_phoenix/gen_status_controller";
 * gen_status_controller(appData, "web");
 * ```
 */
import { join } from "../../utils/path";
import { generateFile } from "..";
import { AppData } from "../../readers/get_app_data";

const gen_status_controller = async (
  { AppDir, AppNameCamel, AppNameSnake }: AppData,
  webName: string = "web",
) => {
  const filename = "status_controller.ex",
    WebDir = join(AppDir, `${AppNameSnake}_${webName}`),
    dir = join(WebDir || "", "lib", `${AppNameSnake}_web/controllers`),
    content = `defmodule ${AppNameCamel}Web.StatusController do
  @moduledoc """
  Reports the cluster: this node, the connected nodes and their count, as JSON.

  ## Examples

      get("/nodes", ${AppNameCamel}Web.StatusController, :index)
      # GET /nodes => {"current_node": "a@localhost", "connected_nodes": [], ...}

  @field_types says node names are strings: they are atoms, sent as strings, and PhoenixSpec cannot infer computed fields.
  """
  use ${AppNameCamel}Web, :controller

  Module.register_attribute(__MODULE__, :field_types, persist: true)
  @field_types current_node: :string, connected_nodes: {:array, :string}, total_nodes: :integer

  @type status_response :: %{
          current_node: String.t(),
          connected_nodes: [String.t()],
          total_nodes: pos_integer(),
          cluster_status: String.t()
        }

  @doc "Responds with this node, the connected nodes and their count as JSON."
  @spec index(Plug.Conn.t(), map()) :: Plug.Conn.t()
  def index(conn, _params), do: json(conn, status())

  @spec status() :: status_response()
  defp status do
    nodes = Node.list()

    %{
      current_node: to_string(Node.self()),
      connected_nodes: Enum.map(nodes, &to_string/1),
      total_nodes: length(nodes) + 1,
      cluster_status: "active"
    }
  end
end`;

  return generateFile({ filename, dir, content }, "gen_status_controller");
};

export { gen_status_controller };
