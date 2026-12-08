/**
 * Adds API auth to the web app: a plug in the api pipeline and a required token in the socket connect.
 *
 * @module injectors/add_auth/add_auth_web_api_auth
 * @example
 * ```ts
 * import { add_auth_web_api_auth } from "@/injectors/add_auth/add_auth_web_api_auth";
 * add_auth_web_api_auth(apiAppData);
 * ```
 */
import { join } from "@/utils/path";
import { inject_file, Injection, InjectType } from "..";
import { ApiAppData } from "@/generators/add_api";

const API_PIPELINE = /(pipeline :api do\s*\n\s*plug\(:accepts, \["json"\]\)\n)/;
// A live entity's stream pipeline, when gen made one before add_auth ran
const SSE_PIPELINE = /(pipeline :sse do\s*\n\s*plug\(:sse_token\)\n)/;
const OPEN_CONNECT =/def connect\(_params, socket, _connect_info\) do\s*\{:ok, socket\}\s*end/;

const once = (marker: string, apply: (content: string) => string) => (content: string) =>
  content.includes(marker) ? content : apply(content);

const required = (pattern: RegExp, file: string) => (content: string) => {
  if (!pattern.test(content)) throw new Error(`${pattern} not found in ${file}`);
  return content;
};

// The web API runs on its own endpoint, so it checks the auth app's bearer tokens directly
const add_auth_web_api_auth = async ({
  WebDir,
  AppNameSnake,
  AppNameCamel,
  ApiNameSnake,
}: ApiAppData) => {
  const authApp = `${AppNameSnake}_${ApiNameSnake}`,
    plug = `${AppNameCamel}Web.Plugs.ApiAuth`,
    mixFile = join(WebDir || "", "mix.exs"),
    routerFile = join(WebDir || "", `lib/${AppNameSnake}_web/router.ex`),
    socketFile = join(WebDir || "", "lib/channels/user_socket.ex"),
    appDep = new RegExp(`(\\{:${AppNameSnake}, in_umbrella: true\\},\\n)`),
    edit = (
      file: string,
      marker: string,
      pattern: RegExp,
      apply: (content: string) => string,
    ): Injection[] => [
      [
        InjectType.REPLACE,
        pattern,
        once(marker, (content) => apply(required(pattern, file)(content))),
      ],
    ];

  return Promise.all([
    inject_file(
      {
        file: mixFile,
        injections: edit(mixFile, `{:${authApp}, in_umbrella: true}`, appDep, (content) =>
          content.replace(appDep, `$1      {:${authApp}, in_umbrella: true},\n`),
        ),
      },
      "add_auth_web_api_auth",
    ),
    inject_file(
      {
        file: routerFile,
        injections: edit(routerFile, plug, API_PIPELINE, (content) =>
          content
            .replace(API_PIPELINE, `$1    plug(${plug})\n`)
            .replace(SSE_PIPELINE, `$1    plug(${plug})\n`),
        ),
      },
      "add_auth_web_api_auth",
    ),
    inject_file(
      {
        file: socketFile,
        injections: edit(socketFile, plug, OPEN_CONNECT, (content) =>
          content
            .replace(
              OPEN_CONNECT,
              `def connect(params, socket, _connect_info) do
    case ${plug}.user_from_token(params["token"]) do
      nil -> :error
      user -> {:ok, socket |> assign(:current_user, user) |> assign(:token, params["token"])}
    end
  end`,
            )
            .replace(
              /def id\(_socket\), do: nil/,
              `# Ithibati broadcasts "disconnect" here when this session is revoked or expires.
  def id(%{assigns: %{token: token}}), do: ${plug}.socket_id(token)`,
            ),
        ),
      },
      "add_auth_web_api_auth",
    ),
  ]);
};

export { add_auth_web_api_auth };
