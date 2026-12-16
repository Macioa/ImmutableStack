/**
 * Wraps a UI's App.tsx in the PhoenixSocketProvider.
 *
 * @module injectors/init_react/inject_socket_provider
 * @example
 * ```ts
 * import { inject_socket_provider } from "@/injectors/init_react/inject_socket_provider";
 * await inject_socket_provider(appData, "ui");
 * ```
 */
import path from "path";
import { inject_file, Injection, InjectType } from "../index";
import { ui_dir } from "../shared/app_dirs";
import { AppData } from "../../readers/get_app_data";

const inject_socket_provider = async (
  { AppNameCamel: _AppNameCamel, AppNameSnake, AppDir }: AppData,
  uiName: string = "ui",
) => {
  const UiDir = ui_dir({ AppNameSnake, AppDir }, uiName),
    file = path.join(UiDir, "src/App.tsx"),
    injections: Injection[] = [
      [
        InjectType.BEFORE,
        /import\s+\{\s*Home\s*\}\s+from\s+['"]@components\/Home['"]/,
        `\nimport { PhoenixSocketProvider } from "@utils/PhoenixSocketContext";\n`,
      ],
      [InjectType.AFTER, /return \(/, `\n<PhoenixSocketProvider>\n`],
      [InjectType.BEFORE, /\)\s*;\s*\}\s*export default App/m, `\n</PhoenixSocketProvider>\n`],
    ];

  return inject_file({ file, injections }, "inject_socket_provider");
};

export { inject_socket_provider };
