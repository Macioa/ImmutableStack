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
import { fallback_controller_content } from "../init_phoenix/gen_fallback_controller";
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
  @doc "Renders a JSON error body from the status in the template name, e.g. 404.json."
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
    content = fallback_controller_content(ApiNameCamel, { html: false });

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
  @doc "Responds with this API app's name and an ok status."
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

  # Node names are atoms, sent as strings: PhoenixSpec cannot infer computed fields
  Module.register_attribute(__MODULE__, :field_types, persist: true)
  @field_types current_node: :string, connected_nodes: {:array, :string}, total_nodes: :integer

  @doc "Responds with this node, the connected nodes and their count as JSON."
  def index(conn, _params) do
    nodes = Node.list()

    status = %{
      current_node: to_string(Node.self()),
      connected_nodes: Enum.map(nodes, &to_string/1),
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
