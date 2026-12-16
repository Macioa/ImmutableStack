/**
 * Writes App.tsx, the root React component of a UI: the shared Home page (lib/typescript/components),
 * which inject_redux_provider and inject_socket_provider wrap in the UI's own store and the socket.
 *
 * @module generators/init_react/gen_app_tsx
 * @example
 * ```ts
 * import { gen_app_tsx } from "@/generators/init_react/gen_app_tsx";
 * gen_app_tsx(appData, "ui");
 * ```
 */
import path from "path";
import { join } from "@/utils/path";
import { generateFile } from "@/generators/index";
import { AppData } from "@/readers/get_app_data";

const gen_app_tsx = async ({ AppNameSnake, AppDir }: AppData, uiName: string = "ui") => {
  const UiDir = path.join(AppDir, `${AppNameSnake}_${uiName}`),
    filename = "App.tsx",
    dir = join(UiDir, "/src/"),
    content = `/**
 * The UI's root component: its own store and the socket around the shared Home page.
 *
 * @module ${AppNameSnake}_${uiName}/App
 * @example
 * \`\`\`tsx
 * import App from "./App";
 * createRoot(document.getElementById("root")!).render(<App />);
 * \`\`\`
 */
import { Home } from "@components/Home";

function App() {
  return (
    <Home />
  );
}

export default App;`;
  return generateFile({ filename, dir, content }, "gen_app_tsx");
};
export { gen_app_tsx };
