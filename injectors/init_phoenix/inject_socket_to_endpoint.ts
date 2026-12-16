/**
 * Adds the /socket UserSocket (websocket only) to the web app's endpoint.
 *
 * @module injectors/init_phoenix/inject_socket_to_endpoint
 * @example
 * ```ts
 * import { inject_socket_to_endpoint } from "@/injectors/init_phoenix/inject_socket_to_endpoint";
 * await inject_socket_to_endpoint(appData, "web");
 * ```
 */
import { join } from "../../utils/path";
import { Injection, InjectType, inject_file } from "..";
import { AppData } from "../../readers/get_app_data";
import { web_dir } from "../shared/app_dirs";

const inject_socket_to_endpoint = async (
  { AppDir, AppNameCamel, AppNameSnake }: AppData,
  webName: string = "web",
) => {
  const WebDir = web_dir({ AppNameSnake, AppDir }, webName),
    file = join(WebDir || "", `lib/${AppNameSnake}_web/endpoint.ex`),
    injections: Injection[] = [
      [
        InjectType.AFTER,
        /\s*use\sPhoenix.Endpoint,\sotp_app:\s:\w+_web/gm,
        `\nsocket "/socket", ${AppNameCamel}Web.UserSocket,
  websocket: true,
  longpoll: false\n`,
      ],
    ];
  return inject_file({ file, injections }, "inject_socket_to_endpoint");
};
export { inject_socket_to_endpoint };
