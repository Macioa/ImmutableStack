/**
 * Writes the web app's root layout for LiveView pages: loads the Phoenix and LiveView JS clients
 * and connects the LiveSocket.
 *
 * @module generators/init_phoenix/gen_live_layout
 * @example
 * ```ts
 * import { gen_live_layout } from "@/generators/init_phoenix/gen_live_layout";
 * await gen_live_layout(appData, "web");
 * ```
 */
import { join } from "../../utils/path";
import { generateFile } from "../index";
import { AppData } from "../../readers/get_app_data";

const layouts = ({ AppNameCamel }: AppData) => `defmodule ${AppNameCamel}Web.Layouts do
  @moduledoc """
  Root layout for LiveView pages: loads the Phoenix and LiveView clients and connects.

  ## Examples

      plug(:put_root_layout, html: {${AppNameCamel}Web.Layouts, :root})
  """
  use Phoenix.Component

  @doc "The HTML document every LiveView page renders inside."
  def root(assigns) do
    ~H"""
    <!DOCTYPE html>
    <html>
      <head>
        <meta name="csrf-token" content={Phoenix.Controller.get_csrf_token()} />
        <script src="/vendor/phoenix/phoenix.min.js"></script>
        <script src="/vendor/phoenix_live_view/phoenix_live_view.min.js"></script>
      </head>
      <body>
        {@inner_content}
        <script>
          const _csrf_token = document.querySelector("meta[name='csrf-token']").content;
          new LiveView.LiveSocket("/live", Phoenix.Socket, { params: { _csrf_token } }).connect();
        </script>
      </body>
    </html>
    """
  end
end
`;

const gen_live_layout = async (appData: AppData, webName: string = "web") => {
  const { AppNameSnake, AppDir } = appData,
    dir = join(AppDir, `${AppNameSnake}_${webName}`, `lib/${AppNameSnake}_web/components`);

  return generateFile(
    { dir, filename: "layouts.ex", content: layouts(appData) },
    "gen_live_layout",
  );
};

export { gen_live_layout };
