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
  """
  use ${AppNameCamel}Web, :controller

  def index(conn, _params) do
    nodes = Node.list()
    current_node = Node.self()
    
    status = %{
      current_node: current_node,
      connected_nodes: nodes,
      total_nodes: length(nodes) + 1,
      cluster_status: "active"
    }
    
    json(conn, status)
  end
end`;

  return generateFile({ filename, dir, content }, "gen_status_controller");
};

export { gen_status_controller };
