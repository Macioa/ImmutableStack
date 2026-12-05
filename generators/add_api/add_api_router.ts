/**
 * Writes the API app's router with marked insertion points for later routes.
 *
 * @module generators/add_api/add_api_router
 * @example
 * ```ts
 * import { add_api_router } from "@/generators/add_api/add_api_router";
 * add_api_router(apiAppData);
 * ```
 */
import { join } from "../../utils/path";
import { generateFile } from "..";
import { mark, CommentType } from "../../repair";
import { ApiAppData } from "./add_api_endpoint";

const add_api_router = async ({ AppDir, AppNameSnake, ApiNameSnake, ApiNameCamel }: ApiAppData) => {
  const filename = "router.ex",
    apiAppName = `${AppNameSnake}_${ApiNameSnake}`,
    dir = join(AppDir || "", `${apiAppName}/lib/${AppNameSnake}_${ApiNameSnake}`),
    routerContent = `defmodule ${ApiNameCamel}.Router do
  @moduledoc """
  Routes the API app's requests: cluster status at /nodes, the UI at / and JSON under /api.
  Generated routes are added below the IMMUTABLE ROUTER marker.

  ## Examples

      scope "/api", ${ApiNameCamel} do
        pipe_through(:api)
        get("/notes", NoteController, :index)
      end
  """
  use ${ApiNameCamel}, :router

  scope "/", ${ApiNameCamel} do
    get("/nodes", StatusController, :index)
    get("/", PageController, :index)
  end

  pipeline :api do
    plug(:accepts, ["json"])
  end

  scope "/api", ${ApiNameCamel} do
    pipe_through(:api)
  end

  if Application.compile_env(:${apiAppName}, :dev_routes) do
    import Phoenix.LiveDashboard.Router

    scope "/dev" do
      pipe_through([:fetch_session, :protect_from_forgery])

      live_dashboard("/dashboard", metrics: ${ApiNameCamel}.Telemetry)
    end
  end
end`,
    content = mark({ str: routerContent, type: "ROUTER" }, "EX" as CommentType);

  return generateFile({ filename, dir, content }, "add_api_router");
};

export { add_api_router };
