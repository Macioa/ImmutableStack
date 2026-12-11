/**
 * Adds a root scope with the PageController index route to the web app's router.
 *
 * @module injectors/init_phoenix/inject_page_to_router
 * @example
 * ```ts
 * import { inject_page_to_router } from "@/injectors/init_phoenix/inject_page_to_router";
 * await inject_page_to_router(appData, "web");
 * ```
 */
import path from "path";
import { inject_file, Injection, InjectType } from "../index";
import { AppData } from "../../readers/get_app_data";
import { web_dir } from "../shared/app_dirs";

const inject_page_to_router = async (
  { AppNameSnake, AppNameCamel, AppDir }: AppData,
  webName: string = "web",
) => {
  const WebDir = web_dir({ AppNameSnake, AppDir }, webName),
    file = path.join(WebDir, `lib/${AppNameSnake}_web/router.ex`),
    injections: Injection[] = [
      [
        InjectType.BEFORE,
        /pipeline\s+\:api\s+do/,
        `
  scope "/", ${AppNameCamel}Web do
    get "/", PageController, :index
  end
`,
      ],
    ];

  return inject_file({ file, injections }, "inject_page_to_router");
};

export { inject_page_to_router };
