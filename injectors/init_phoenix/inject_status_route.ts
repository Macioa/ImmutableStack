/**
 * Adds the /nodes StatusController route to the web app's root scope.
 *
 * @module injectors/init_phoenix/inject_status_route
 * @example
 * ```ts
 * import { inject_status_route } from "@/injectors/init_phoenix/inject_status_route";
 * await inject_status_route(appData, "web");
 * ```
 */
import path from "path";
import { inject_file, Injection, InjectType as T } from "../index";
import { AppData } from "../../readers/get_app_data";
import { web_dir } from "../shared/app_dirs";

const inject_status_route = async ({ AppDir, AppNameSnake }: AppData, webName: string = "web") => {
  const WebDir = web_dir({ AppNameSnake, AppDir }, webName),
    file = path.join(WebDir || ".", `lib/${AppNameSnake}_web/router.ex`),
    injections: Injection[] = [
      [
        T.AFTER,
        /scope "\/", .* do\s*\n/,
        `    get("/nodes", StatusController, :index)
`,
      ],
    ];

  return inject_file({ file, injections }, "inject_status_route");
};

export { inject_status_route };
