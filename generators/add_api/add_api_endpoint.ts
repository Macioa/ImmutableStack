/**
 * Writes the API app's Phoenix endpoint module and defines the ApiAppData type shared by the add_api generators.
 *
 * @module generators/add_api/add_api_endpoint
 * @example
 * ```ts
 * import { add_api_endpoint } from "@/generators/add_api/add_api_endpoint";
 * add_api_endpoint(apiAppData);
 * ```
 */
import { generateFile } from "@/generators/index";
import { api_paths } from "./api_paths";
import { AppData } from "../../readers/get_app_data";
import crypto from "crypto";

/** ApiPortEnv: the env var that overrides ApiPort in dev, set with ApiPort by resolve_api_port */
type ApiAppData = AppData & {
  ApiNameSnake: string;
  ApiNameCamel: string;
  ApiPort?: number;
  ApiPortEnv?: string;
};

const add_api_endpoint = async ({
  AppDir,
  AppNameSnake,
  AppNameCamel,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) => {
  const filename = "endpoint.ex",
    { apiAppName, libDir } = api_paths({ AppDir, AppNameSnake, ApiNameSnake }),
    dir = libDir,
    signingKey = crypto.randomBytes(8).toString("hex"),
    encryptionKey = crypto.randomBytes(8).toString("hex"),
    content = `defmodule ${ApiNameCamel}.Endpoint do
  @moduledoc """
  The API app's HTTP endpoint: static files, the /socket channels and the router, with the
  session and request plugs in front.

  ## Examples

      ${ApiNameCamel}.Endpoint.url()
      ${ApiNameCamel}.Endpoint.broadcast("room:lobby", "new_msg", %{body: "hi"})
  """
  use Phoenix.Endpoint, otp_app: :${apiAppName}

  socket("/socket", ${ApiNameCamel}.UserSocket,
    websocket: true,
    longpoll: false
  )

  @session_options [
    store: :cookie,
    key: "_${apiAppName}_key",
    signing_salt: "${signingKey}",
    encryption_salt: "${encryptionKey}",
    same_site: "Lax",
    secure: Application.compile_env(:${apiAppName}, :secure_cookies, false)
  ]

  socket("/live", Phoenix.LiveView.Socket,
    websocket: [connect_info: [session: @session_options]],
    longpoll: [connect_info: [session: @session_options]]
  )

  plug(${AppNameCamel}.Plugs.ClientIp)
  plug(${AppNameCamel}.Plugs.SecurityHeaders)

  plug(Plug.Static,
    at: "/",
    from: :${apiAppName},
    gzip: false,
    only: ~w(assets fonts images js css vite.svg index.html)
  )

  if code_reloading? do
    plug(Phoenix.CodeReloader)
    plug(Phoenix.Ecto.CheckRepoStatus, otp_app: :${apiAppName})
  end

  plug(Phoenix.LiveDashboard.RequestLogger,
    param_key: "request_logger",
    cookie_key: "request_logger"
  )

  plug(Plug.RequestId)
  plug(Plug.Telemetry, event_prefix: [:phoenix, :endpoint])

  plug(Plug.Parsers,
    parsers: [:urlencoded, :multipart, :json],
    pass: ["*/*"],
    json_decoder: Phoenix.json_library()
  )

  plug(CORSPlug, origin: &__MODULE__.cors_origins/0)
  plug(Plug.MethodOverride)
  plug(Plug.Head)
  plug(Plug.Session, @session_options)
  plug(${ApiNameCamel}.Router)

  @doc "The CORS origins allowed by this endpoint, read at runtime from the CORSPlug config so they follow PORT."
  def cors_origins, do: Application.get_env(:${AppNameSnake}, CORSPlug)[:origin]
end`;

  return generateFile({ filename, dir, content }, "add_api_endpoint");
};

export { add_api_endpoint };
export type { ApiAppData };
