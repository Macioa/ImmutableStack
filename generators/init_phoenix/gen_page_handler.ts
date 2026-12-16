/**
 * Writes the Phoenix page controller that serves each React UI, one serve_ui action per UI. Also exports the uiAction and serveUi helpers that add_ui uses to add its own action.
 *
 * @module generators/init_phoenix/gen_page_handler
 * @example
 * ```ts
 * import { gen_page_controller } from "@/generators/init_phoenix/gen_page_handler";
 * gen_page_controller(appData, "ui", "web");
 * ```
 */
import { join } from "../../utils/path";
import { generateFile } from "../index";
import { AppData } from "../../readers/get_app_data";

/** One action per UI, each a call to serve_ui (add_ui adds its own the same way) */
const uiAction = (action: string, uiName: string) =>
  `  @doc "Serves the ${uiName} UI: its built index.html, a redirect to its own server, or 404."\n  def ${action}(conn, _params), do: serve_ui(conn, "${uiName}")\n`;

/** The UI's build, its server's URL, or 404 (add_ui adds it to controllers generated before it) */
const SERVE_UI_MARKER = "  # The UI's build in priv/static";
const serveUi = (
  AppNameSnake: string,
) => `${SERVE_UI_MARKER} when this release holds it. A web release without UIs (each
  # UI its own server) redirects to the UI's server when <UI>_URL is set, or answers 404.
  defp serve_ui(conn, ui) do
    path = Path.join([:code.priv_dir(:${AppNameSnake}_web), "static", ui, "index.html"])

    cond do
      File.regular?(path) -> conn |> put_resp_content_type("text/html") |> send_file(200, path)
      url = System.get_env("#{String.upcase(ui)}_URL") -> redirect(conn, external: url)
      true -> send_resp(conn, 404, "#{ui} is not served by this release")
    end
  end
`;

const pageController = ({ AppNameSnake, AppNameCamel }: AppData, uiName: string) => `
defmodule ${AppNameCamel}Web.PageController do
  @moduledoc """
  Serves a UI's built index.html from priv/static, or redirects to the UI's own server when it
  runs apart from this release.

  ## Examples

      get("/", ${AppNameCamel}Web.PageController, :index)
  """
  use ${AppNameCamel}Web, :controller

${uiAction("index", uiName)}
${serveUi(AppNameSnake)}end
`;

const gen_page_controller = async (
  appData: AppData,
  uiName: string = "ui",
  webName: string = "web",
) => {
  const { AppNameSnake, AppDir } = appData,
    WebDir = join(AppDir, `${AppNameSnake}_${webName}`),
    controllersPath = join(WebDir, `/lib/${AppNameSnake}_web/controllers`);

  return generateFile(
    {
      dir: controllersPath,
      filename: "page_controller.ex",
      content: pageController(appData, uiName),
    },
    "gen_page_controller",
  );
};

export { gen_page_controller, uiAction, serveUi, SERVE_UI_MARKER };
