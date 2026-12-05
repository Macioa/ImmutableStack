/**
 * Creates the React UI app with Create-React-App.
 *
 * @module composite/init_react/init_react_app_with_createreactapp
 * @example
 * ```ts
 * import { init_react_app_with_createreactapp } from "@/composite/init_react/init_react_app_with_createreactapp";
 * await init_react_app_with_createreactapp("my_app", appData.AppDir);
 * ```
 */
import { execute as exec } from "../../runners";
import { log } from "../../utils/logger";

const init_react_app_with_createreactapp = async (projectName: string, appdir: string) => {
  log(
    { level: 2, color: "BLUE" },
    `\nGenerating React app: ${projectName}_ui with Create-React-App ...`,
  );
  return exec(
    {
      command: `npx create-react-app ${projectName}_ui --template typescript`,
      dir: appdir,
    },
    "init_react_app_with_createreactapp",
  );
};

export { init_react_app_with_createreactapp };
