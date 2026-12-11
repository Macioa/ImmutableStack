/**
 * Marks the web app's router.ex with ROUTER comment markers so later generators can inject routes.
 *
 * @module injectors/init_phoenix/mark_router
 * @example
 * ```ts
 * import { mark_router } from "@/injectors/init_phoenix/mark_router";
 * await mark_router(appData, "web");
 * ```
 */
import path from "path";
import { inject_file, Injection, InjectType } from "..";
import { CommentType, mark } from "../../repair";
import { AppData } from "../../readers/get_app_data";
import { web_dir } from "../shared/app_dirs";

const mark_router = async ({ AppDir, AppNameSnake }: AppData, webName: string = "web") => {
  const WebDir = web_dir({ AppNameSnake, AppDir }, webName),
    file = path.join(WebDir || ".", `lib/${AppNameSnake}_web/router.ex`),
    injections: Injection[] = [
      [InjectType.REPLACE, /.*/gms, (str) => mark({ str, type: "ROUTER" }, "EX" as CommentType)],
    ];

  return inject_file({ file, injections }, "mark_router");
};

export { mark_router };
