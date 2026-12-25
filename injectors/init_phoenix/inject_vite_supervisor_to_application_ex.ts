/**
 * Adds the ViteDevSupervisor child after the endpoint in the web app's application.ex, only when it is compiled (dev)
 * and the server serves pages. When a server stops, its supervisor stops the project's Vite, so a cluster node that
 * serves none must not start one.
 *
 * @module injectors/init_phoenix/inject_vite_supervisor_to_application_ex
 * @example
 * ```ts
 * import { inject_vite_supervisor_to_application_ex } from "@/injectors/init_phoenix/inject_vite_supervisor_to_application_ex";
 * await inject_vite_supervisor_to_application_ex(appData, "web");
 * ```
 */
import path from "path";
import { inject_file, Injection, InjectType } from "../index";
import { AppData } from "../../readers/get_app_data";
import { web_dir } from "../shared/app_dirs";

const inject_vite_supervisor_to_application_ex = async (
  { AppNameSnake, AppNameCamel, AppDir }: AppData,
  webName: string = "web",
) => {
  const WebDir = web_dir({ AppNameSnake, AppDir }, webName),
    file = path.join(WebDir, `lib/${AppNameSnake}_web/application.ex`),
    injections: Injection[] = [
      [
        InjectType.REPLACE,
        new RegExp(`${AppNameCamel}Web\\.Endpoint\\n\\s+\\]`),
        `
      ${AppNameCamel}Web.Endpoint,
      (if Code.ensure_loaded?(${AppNameCamel}.ViteDevSupervisor) and Application.get_env(:phoenix, :serve_endpoints, false), do: {${AppNameCamel}.ViteDevSupervisor, []})
    ]
    |> Enum.filter(&(&1 != nil))
`,
      ],
    ];

  return inject_file({ file, injections }, "inject_vite_supervisor_to_application_ex");
};

export { inject_vite_supervisor_to_application_ex };
