/**
 * Adds CORSPlug to the web endpoint, with a cors_origins function that reads the origins at runtime,
 * a Secure session cookie wherever :secure_cookies is set (prod), and the SecurityHeaders plug before
 * static files, so every response carries the security headers.
 *
 * @module injectors/init_phoenix/inject_web_endpoint
 * @example
 * ```ts
 * import { inject_web_endpoint } from "@/injectors/init_phoenix/inject_web_endpoint";
 * await inject_web_endpoint(appData, "web");
 * ```
 */
import path from "path";
import { inject_file, Injection, InjectType } from "../index";
import { AppData } from "../../readers/get_app_data";
import { web_dir } from "../shared/app_dirs";

const inject_web_endpoint = async (
  { AppNameSnake, AppNameCamel, AppDir }: AppData,
  webName: string = "web",
) => {
  const WebDir = web_dir({ AppNameSnake, AppDir }, webName),
    file = path.join(WebDir, `lib/${AppNameSnake}_web/endpoint.ex`),
    injections: Injection[] = [
      [
        InjectType.BEFORE,
        /# Serve at "\/" the static files/,
        `plug(${AppNameCamel}.Plugs.ClientIp)\n  plug(${AppNameCamel}.Plugs.SecurityHeaders)\n\n  `,
      ],
      [
        InjectType.AFTER,
        /same_site:\s"Lax"/,
        `,\n    secure: Application.compile_env(:${AppNameSnake}_web, :secure_cookies, false)`,
      ],
      [
        InjectType.BEFORE,
        /plug\sPlug\.MethodOverride/,
        `plug CORSPlug,
    origin: &__MODULE__.cors_origins/0,
    headers: ["Range", "If-Match", "If-Range" | CORSPlug.defaults()[:headers]],
    expose: ["ETag", "Content-Range", "Accept-Ranges"]

  `,
      ],
      [
        InjectType.AFTER,
        /plug\s\w+Web\.Router/,
        `

  @doc "The CORS origins allowed by this endpoint, read at runtime from the CORSPlug config so they follow PORT."
  def cors_origins, do: Application.get_env(:${AppNameSnake}, CORSPlug)[:origin]`,
      ],
    ];

  return inject_file({ file, injections }, "inject_web_endpoint");
};

export { inject_web_endpoint };
