/**
 * Puts an app behind the auth app: its api and sse pipelines run the auth app's ApiAuth plug, its
 * /socket reads the HttpOnly access cookie through SocketAuth, and it depends on the auth app.
 * Its endpoint allows the account headers across origins.
 * The admin app also requires the "admin" access tag. add_auth runs it on every app that exists,
 * add_api on an app added later.
 *
 * @module injectors/add_auth/add_auth_app_auth
 * @example
 * ```ts
 * import { add_auth_apps_auth, add_auth_app_auth } from "@/injectors/add_auth/add_auth_app_auth";
 * add_auth_apps_auth(appData);
 * add_auth_app_auth(appData, "admin");
 * ```
 */
import { join } from "@/utils/path";
import { AppData } from "@/readers/get_app_data";
import { get_components } from "@/readers/get_components";
import { edit_once_if_matches, edit_once_if_present } from "@/utils/edit_once";
import { AUTH_API } from "@/generators/add_payments/payments_app_data";

const ADMIN = "admin";
const CALLER = "add_auth_app_auth";

const API_PIPELINE = /pipeline :api do\s*\n\s*plug\(:accepts, \["json"\]\)\n/;
const SSE_PIPELINE =
  /(pipeline :sse do\s*\n)(\s*plug\(:sse_token\)\n)?(\s*end\n)(\s*defp sse_token\(conn, _opts\) do[\s\S]*?\n  end\n)?/;
const SOCKET =
  /socket\(?"\/socket", ([\w.]+\.UserSocket),\s*websocket: true,\s*longpoll: false\s*\)?/;
const OPEN_SOCKET =
  /def connect\(_params, socket, _connect_info\) do\s*\{:ok, socket\}\s*end(\s*)def id\(_socket\), do: nil/;

const CORS = /plug[\s(]+CORSPlug,\s*origin: &__MODULE__\.cors_origins\/0\s*(\))?(?=\n)/;

/** CORSPlug's default headers, and the two that name the current account */
const ACCOUNT_CORS = `plug(CORSPlug,
    origin: &__MODULE__.cors_origins/0,
    headers: CORSPlug.defaults()[:headers] ++ ["X-Account-Id", "X-Account-Scope"]
  )`;

const editIfPresent = (
  file: string,
  marker: string,
  anchor: RegExp,
  replace: (match: string) => string,
) => edit_once_if_present(file, marker, anchor, replace, CALLER);

const editIfMatches = (
  file: string,
  marker: string,
  anchor: RegExp,
  replace: (match: string) => string,
) => edit_once_if_matches(file, marker, anchor, replace, CALLER);

const umbrellaAppFiles = ({ AppDir, AppNameSnake }: AppData, name: string) => {
  const app = `${AppNameSnake}_${name}`,
    dir = join(AppDir, app);
  return {
    mix: join(dir, "mix.exs"),
    router: join(dir, `lib/${app}/router.ex`),
    endpoint: join(dir, `lib/${app}/endpoint.ex`),
    socket: join(dir, "lib/channels/user_socket.ex"),
  };
};

const add_auth_app_auth = (appData: AppData, name: string) => {
  const { AppNameSnake } = appData,
    { ApiNameSnake: authName, ApiNameCamel: auth } = AUTH_API,
    plug = `${auth}.Plugs.ApiAuth`,
    { mix, router, endpoint, socket } = umbrellaAppFiles(appData, name),
    authDep = `{:${AppNameSnake}_${authName}, in_umbrella: true}`,
    coreDep = new RegExp(`\\{:${AppNameSnake}, in_umbrella: true\\},?\\n`),
    isAuth = name === authName,
    isAdmin = name === ADMIN,
    tags = isAdmin ? `, tags: ["${ADMIN}"]` : "",
    access = isAdmin ? `    plug(${auth}.Plugs.RequireAccess, tag: :${ADMIN})\n` : "",
    who = isAdmin ? `signed-in admins only (the "${ADMIN}" access tag)` : "signed-in users only";

  return [
    isAuth ? [] : editIfPresent(mix, authDep, coreDep, (m) => `${m}      ${authDep},\n`),
    isAuth
      ? []
      : editIfPresent(
          router,
          `${plug})\n`,
          API_PIPELINE,
          (m) => `${m}    plug(${plug})\n${access}`,
        ),
    isAuth
      ? []
      : editIfMatches(router, `pipeline :sse do\n    plug(${plug})`, SSE_PIPELINE, (m) =>
          m.replace(SSE_PIPELINE, `$1    plug(${plug})\n$3`),
        ),
    editIfPresent(endpoint, `${auth}.SocketAuth`, SOCKET, (m) =>
      m.replace(SOCKET, `socket("/socket", $1, ${auth}.SocketAuth.socket_options())`),
    ),
    editIfMatches(endpoint, "X-Account-Id", CORS, () => ACCOUNT_CORS),
    editIfPresent(
      socket,
      `${auth}.SocketAuth`,
      OPEN_SOCKET,
      (m) => `def connect(params, socket, connect_info),
    do: ${auth}.SocketAuth.connect(params, socket, connect_info${tags})${m.replace(OPEN_SOCKET, "$1")}def id(socket), do: ${auth}.SocketAuth.id(socket)`,
    ),
    editIfMatches(
      socket,
      `/socket: ${who}`,
      /\/socket: accepts every connection/,
      () => `/socket: ${who}, by the HttpOnly access cookie (see ${auth}.SocketAuth)`,
    ),
  ].flat();
};

const add_auth_apps_auth = (appData: AppData) =>
  get_components(appData)
    .filter(({ kind }) => kind === "elixir")
    .flatMap(({ name }) => add_auth_app_auth(appData, name));

export { add_auth_app_auth, add_auth_apps_auth };
