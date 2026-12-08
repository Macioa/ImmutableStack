/**
 * Adds CORSPlug to the web endpoint, with a cors_origins function that reads the origins at runtime.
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

const inject_web_endpoint = async ({ AppNameSnake, AppDir }: AppData, webName: string = "web") => {
  const WebDir = path.join(AppDir, `${AppNameSnake}_${webName}`),
    file = path.join(WebDir, `lib/${AppNameSnake}_web/endpoint.ex`),
    injections: Injection[] = [
      [
        InjectType.BEFORE,
        /plug\sPlug\.MethodOverride/,
        `plug CORSPlug, origin: &__MODULE__.cors_origins/0\n`,
      ],
      [
        InjectType.AFTER,
        /plug\s\w+Web\.Router/,
        `

  # Read at runtime: the origins follow PORT, which can differ from when this was compiled
  @doc "The CORS origins allowed by this endpoint, from the CORSPlug config."
  def cors_origins, do: Application.get_env(:${AppNameSnake}, CORSPlug)[:origin]`,
      ],
    ];

  return inject_file({ file, injections }, "inject_web_endpoint");
};

export { inject_web_endpoint };
