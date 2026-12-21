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
import { api_paths } from "./api_paths";

const add_api_error_json = async ({
  AppDir,
  AppNameSnake,
  AppNameCamel: _AppNameCamel,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) => {
  const filename = "error_json.ex",
    { libDir } = api_paths({ AppDir, AppNameSnake, ApiNameSnake }),
    dir = join(libDir, "controllers"),
    content = `defmodule ${ApiNameCamel}.ErrorJSON do
  @moduledoc """
  Renders the API app's JSON error bodies, invoked by its endpoint on errors. The body types
  live in \`ImmSpecNSwag.ImmErrorBody\`.

  ## Examples

      ${ApiNameCamel}.ErrorJSON.render("404.json", %{})
      # => %{errors: %{detail: "Not Found"}}
  """
  alias ImmSpecNSwag.ImmErrorBody, as: ErrorBody

  @doc "Renders a JSON error body from the status in the template name, e.g. 404.json."
  @spec render(String.t() | atom(), map()) :: ErrorBody.detail_error()
  def render(template, _assigns),
    do: template |> Phoenix.Controller.status_message_from_template() |> ErrorBody.detail()
end`;

  return generateFile({ filename, dir, content }, "add_api_error_json");
};

const add_api_fallback_controller = async ({
  AppDir,
  AppNameSnake,
  AppNameCamel,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) => {
  const filename = "fallback_controller.ex",
    { libDir } = api_paths({ AppDir, AppNameSnake, ApiNameSnake }),
    dir = join(libDir, "controllers"),
    content = fallback_controller_content(ApiNameCamel, {
      AppNameCamel,
      html: false,
    });

  return generateFile(
    { filename, dir, content },
    "add_api_fallback_controller",
  );
};

const add_api_page_controller = async ({
  AppDir,
  AppNameSnake,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) => {
  const filename = "page_controller.ex",
    { apiAppName, libDir } = api_paths({ AppDir, AppNameSnake, ApiNameSnake }),
    dir = join(libDir, "controllers"),
    content = `defmodule ${ApiNameCamel}.PageController do
  @moduledoc """
  Serves a UI's built index.html from priv/static, or redirects to the UI's own server when it
  runs apart from this release.

  ## Examples

      get("/", ${ApiNameCamel}.PageController, :index)
  """
  use ${ApiNameCamel}, :controller
  
  @type health_response :: %{name: String.t(), status: String.t()}

  @doc "Responds with this API app's name and an ok status: API apps have no UI, so the root reports the app and its status."
  @spec index(Plug.Conn.t(), map()) :: Plug.Conn.t()
  def index(conn, _params), do: json(conn, health())

  @spec health() :: health_response()
  defp health, do: %{name: "${apiAppName}", status: "ok"}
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
    { libDir } = api_paths({ AppDir, AppNameSnake, ApiNameSnake }),
    dir = join(libDir, "controllers"),
    content = `defmodule ${ApiNameCamel}.StatusController do
  @moduledoc """
  Reports the cluster: this node, the connected nodes and their count, as JSON.

  ## Examples

      get("/nodes", ${ApiNameCamel}.StatusController, :index)

  @field_types says node names are strings: they are atoms, sent as strings, and PhoenixSpec cannot infer computed fields.
  """
  use ${ApiNameCamel}, :controller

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

  return generateFile({ filename, dir, content }, "add_api_status_controller");
};

export {
  add_api_error_json,
  add_api_fallback_controller,
  add_api_page_controller,
  add_api_status_controller,
};
