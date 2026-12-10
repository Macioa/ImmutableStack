/**
 * Wires LiveView into the web app so a page only needs its module and a route: `use <Web>, :live_view`,
 * the LiveView router macros, a :browser pipeline with the root layout, and the Phoenix and LiveView
 * JS clients served from their packages.
 *
 * @module injectors/init_phoenix/inject_live_view_to_web
 * @example
 * ```ts
 * import { inject_live_view_to_web } from "@/injectors/init_phoenix/inject_live_view_to_web";
 * await inject_live_view_to_web(appData, "web");
 * ```
 */
import path from "path";
import { inject_file, Injection, InjectType as T } from "../index";
import { AppData } from "../../readers/get_app_data";
import { rootStaticPlug } from "./inject_static_ouput_to_endpoint";
import { AUTH_API } from "../../generators/add_payments/payments_app_data";

const webModule = (lib: string, web: string) => {
  const injections: Injection[] = [
    [T.AFTER, /def router do[\s\S]*?import Phoenix\.Controller\n/, `      import Phoenix.LiveView.Router\n`],
    [
      T.BEFORE,
      /\n  def verified_routes do/,
      `\n  def live_view do\n    quote do\n      use Phoenix.LiveView\n    end\n  end\n`,
    ],
  ];

  return inject_file({ file: `${lib}.ex`, injections }, "inject_live_view_to_web");
};

const endpoint = (lib: string, AppNameSnake: string) => {
  const injections: Injection[] = [
    [
      T.BEFORE,
      rootStaticPlug(AppNameSnake),
      `# The Phoenix and LiveView JS clients, served from their packages
  plug(Plug.Static, at: "/vendor/phoenix", from: {:phoenix, "priv/static"})
  plug(Plug.Static, at: "/vendor/phoenix_live_view", from: {:phoenix_live_view, "priv/static"})

  `,
    ],
  ];

  return inject_file({ file: path.join(lib, "endpoint.ex"), injections, formatFirst: true }, "inject_live_view_to_web");
};

// signIn: the auth app's access cookie or a bearer header, never a token in the URL
const sse_router_block = (web: string, signIn: boolean) => `pipeline :sse do${signIn ? `\n    plug(${AUTH_API.ApiNameCamel}.Plugs.ApiAuth)` : ""}
  end

  scope "/sse", ${web} do
    pipe_through(:sse)
  end

  `;

const router = (lib: string, web: string) => {
  const injections: Injection[] = [
    [
      T.BEFORE,
      /pipeline\s+:api\s+do/,
      `# LiveView pages: live("/path", SomeLive) in a scope that pipes through :browser
  pipeline :browser do
    plug(:fetch_session)
    plug(:put_root_layout, html: {${web}.Layouts, :root})
    plug(:protect_from_forgery)
  end

  ${sse_router_block(web, false)}`,
    ],
  ];

  return inject_file({ file: path.join(lib, "router.ex"), injections }, "inject_live_view_to_web");
};

const inject_live_view_to_web = async (appData: AppData, webName: string = "web") => {
  const { AppDir, AppNameSnake, AppNameCamel } = appData,
    lib = path.join(AppDir, `${AppNameSnake}_${webName}`, "lib", `${AppNameSnake}_web`),
    web = `${AppNameCamel}Web`;

  return [await webModule(lib, web), await endpoint(lib, AppNameSnake), await router(lib, web)].flat();
};

export { inject_live_view_to_web, sse_router_block };
