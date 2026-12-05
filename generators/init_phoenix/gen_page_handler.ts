import { join } from "../../utils/path";
import { generateFile } from "../index";
import { AppData } from "../../readers/get_app_data";

// One action per UI, each a call to serve_ui (add_ui adds its own the same way)
const uiAction = (action: string, uiName: string) => `  def ${action}(conn, _params), do: serve_ui(conn, "${uiName}")\n`;

const pageController = ({ AppNameSnake, AppNameCamel }: AppData, uiName: string) => `
defmodule ${AppNameCamel}Web.PageController do
  use ${AppNameCamel}Web, :controller

${uiAction("index", uiName)}
  # The UI's build in priv/static when this release holds it. A web release without UIs (each
  # UI its own server) redirects to the UI's server when <UI>_URL is set, or answers 404.
  defp serve_ui(conn, ui) do
    path = Path.join([:code.priv_dir(:${AppNameSnake}_web), "static", ui, "index.html"])

    cond do
      File.regular?(path) -> conn |> put_resp_content_type("text/html") |> send_file(200, path)
      url = System.get_env("#{String.upcase(ui)}_URL") -> redirect(conn, external: url)
      true -> send_resp(conn, 404, "#{ui} is not served by this release")
    end
  end
end
`;

const gen_page_controller = async (appData: AppData, uiName: string = "ui", webName: string = "web") => {
  const { AppNameSnake, AppDir } = appData;
  const WebDir = join(AppDir, `${AppNameSnake}_${webName}`);
  const controllersPath = join(WebDir, `/lib/${AppNameSnake}_web/controllers`);

  return generateFile({ dir: controllersPath, filename: "page_controller.ex", content: pageController(appData, uiName) }, "gen_page_controller");
};

export { gen_page_controller, uiAction };
