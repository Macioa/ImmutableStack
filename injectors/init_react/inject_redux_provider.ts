/**
 * Wraps a UI's App.tsx in the react-redux Provider with the app's store.
 *
 * @module injectors/init_react/inject_redux_provider
 * @example
 * ```ts
 * import { inject_redux_provider } from "@/injectors/init_react/inject_redux_provider";
 * await inject_redux_provider(appData, "ui");
 * ```
 */
import path from "path";
import { inject_file, Injection, InjectType } from "../index";
import { ui_dir } from "../shared/app_dirs";
import { AppData } from "../../readers/get_app_data";

const inject_redux_provider = async (
  { AppNameCamel, AppNameSnake, AppDir }: AppData,
  uiName: string = "ui",
) => {
  const UiDir = ui_dir({ AppNameSnake, AppDir }, uiName),
    file = path.join(UiDir, "src/App.tsx"),
    injections: Injection[] = [
      [
        InjectType.BEFORE,
        /import\s+\{\s*Home\s*\}\s+from\s+['"]@components\/Home['"]/,
        `\nimport { Provider } from 'react-redux';\n import { ${AppNameCamel}Store } from './store';\n`,
      ],
      [InjectType.AFTER, /return \(/, `\n<Provider store={${AppNameCamel}Store}>\n`],
      [InjectType.BEFORE, /\)\s*;\s*\}\s*export default App/m, `\n</Provider>\n`],
    ];

  return inject_file({ file, injections }, "inject_redux_provider");
};

export { inject_redux_provider };
