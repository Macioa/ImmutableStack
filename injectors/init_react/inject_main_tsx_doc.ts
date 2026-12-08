/**
 * Puts a TypeDoc header at the top of a UI's main.tsx, which Vite's template writes without one.
 *
 * @module injectors/init_react/inject_main_tsx_doc
 * @example
 * ```ts
 * import { inject_main_tsx_doc } from "@/injectors/init_react/inject_main_tsx_doc";
 * await inject_main_tsx_doc(appData, "ui");
 * ```
 */
import path from "path";
import { inject_file, InjectType } from "../index";
import { AppData } from "../../readers/get_app_data";

// The UI app (my_app_ui) names the module: every UI has a main.tsx
const mainTsxDoc = (app: string) => `/**
 * The UI's entry point: mounts App into the #root element of index.html.
 *
 * @module ${app}/main
 * @example
 * \`\`\`html
 * <div id="root"></div>
 * <script type="module" src="/src/main.tsx"></script>
 * \`\`\`
 */
`;

const withDoc = (app: string) => (content: string) =>
  content.trimStart().startsWith("/**") ? content : `${mainTsxDoc(app)}${content}`;

const inject_main_tsx_doc = async ({ AppNameSnake, AppDir }: AppData, uiName: string = "ui") =>
  inject_file(
    {
      file: path.join(AppDir, `${AppNameSnake}_${uiName}`, "src/main.tsx"),
      injections: [[InjectType.REPLACE, /[\s\S]*/, withDoc(`${AppNameSnake}_${uiName}`)]],
    },
    "inject_main_tsx_doc",
  );

export { inject_main_tsx_doc };
