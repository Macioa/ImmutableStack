/**
 * Writes the API app's base controllers: error JSON, fallback, page and status.
 *
 * @module generators/add_api/add_api_controllers
 * @example
 * ```ts
 * import { add_api_status_controller } from "@/generators/add_api/add_api_controllers";
 * add_api_status_controller(apiAppData);
 * ```
 */
import { join } from "../../utils/path";
import { generateFile } from "..";
import { ApiAppData } from "./add_api_endpoint";

const add_api_error_json = async ({
  AppDir,
  AppNameSnake,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) => {
  const filename = "error_json.ex",
    apiAppName = `${AppNameSnake}_${ApiNameSnake}`,
    dir = join(AppDir || "", `${apiAppName}/lib/${AppNameSnake}_${ApiNameSnake}/controllers`),
    content = `defmodule ${ApiNameCamel}.ErrorJSON do
  @moduledoc """
  Renders the API app's JSON error bodies, invoked by its endpoint on errors.

  ## Examples

      ${ApiNameCamel}.ErrorJSON.render("404.json", %{})
      # => %{errors: %{detail: "Not Found"}}
  """
  def render(template, _assigns) do
    %{errors: %{detail: Phoenix.Controller.status_message_from_template(template)}}
  end
end`;

  return generateFile({ filename, dir, content }, "add_api_error_json");
};

const add_api_fallback_controller = async ({
  AppDir,
  AppNameSnake,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) => {
  const filename = "fallback_controller.ex",
    apiAppName = `${AppNameSnake}_${ApiNameSnake}`,
    dir = join(AppDir || "", `${apiAppName}/lib/${AppNameSnake}_${ApiNameSnake}/controllers`),
    content = `defmodule ${ApiNameCamel}.FallbackController do
  @moduledoc """
  Translates controller action results into valid Plug.Conn responses.

  ## Examples

      action_fallback(${ApiNameCamel}.FallbackController)
  """
  use ${ApiNameCamel}, :controller

  def call(conn, {:error, %Ecto.Changeset{} = changeset}) do
    conn
    |> put_status(:unprocessable_entity)
    |> put_view(json: ${ApiNameCamel}.ChangesetJSON)
    |> render(:error, changeset: changeset)
  end

  def call(conn, {:error, :not_found}) do
    conn
    |> put_status(:not_found)
    |> put_view(json: ${ApiNameCamel}.ErrorJSON)
    |> render(:"404")
  end
end`;

  return generateFile({ filename, dir, content }, "add_api_fallback_controller");
};

const add_api_page_controller = async ({
  AppDir,
  AppNameSnake,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) => {
  const filename = "page_controller.ex",
    apiAppName = `${AppNameSnake}_${ApiNameSnake}`,
    dir = join(AppDir || "", `${apiAppName}/lib/${AppNameSnake}_${ApiNameSnake}/controllers`),
    content = `defmodule ${ApiNameCamel}.PageController do
  @moduledoc """
  Serves a UI's built index.html from priv/static, or redirects to the UI's own server when it
  runs apart from this release.

  ## Examples

      get("/", ${ApiNameCamel}.PageController, :index)
  """
  use ${ApiNameCamel}, :controller
  
  # API apps have no UI, so the root reports the app and its status
  def index(conn, _params) do
    json(conn, %{name: "${apiAppName}", status: "ok"})
  end
end`;

  return generateFile({ filename, dir, content }, "add_api_page_controller");
};

const add_api_status_controller = async ({
  AppDir,
  AppNameSnake,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) => {
  const filename = "status_controller.ex",
    apiAppName = `${AppNameSnake}_${ApiNameSnake}`,
    dir = join(AppDir || "", `${apiAppName}/lib/${AppNameSnake}_${ApiNameSnake}/controllers`),
    content = `defmodule ${ApiNameCamel}.StatusController do
  @moduledoc """
  Reports the cluster: this node, the connected nodes and their count, as JSON.

  ## Examples

      get("/nodes", ${ApiNameCamel}.StatusController, :index)
  """
  use ${ApiNameCamel}, :controller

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

  return generateFile({ filename, dir, content }, "add_api_status_controller");
};

export {
  add_api_error_json,
  add_api_fallback_controller,
  add_api_page_controller,
  add_api_status_controller,
};
