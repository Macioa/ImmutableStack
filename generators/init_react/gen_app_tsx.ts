/**
 * Writes App.tsx, the root React component of a UI.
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
 * The UI's root component: the landing page shown at /.
 *
 * @module ${AppNameSnake}_${uiName}/App
 * @example
 * \`\`\`tsx
 * import App from "./App";
 * createRoot(document.getElementById("root")!).render(<App />);
 * \`\`\`
 */
import reactLogo from "./assets/react.svg";
import immutablelogo from "./assets/logo3.webp";
import { Evolution } from "./evolution/Evolution";
// Shared --imm-* tokens and primitives; the page styles depend on them
import "@components/styles.css";
import "./App.css";

/** Feature panels go in <main>: <section className="panel"> with an <h2 className="panel-title"> */
function App() {
  return (
    <>
      <header className="hero">
        <a
          href="https://github.com/macioa/immutablestack"
          target="_blank"
          rel="noreferrer"
          className="banner"
        >
          <h1 className="immutable">Immutable Stack</h1>
          <span className="logo-overlay-container">
            <img src={reactLogo} className="logo react" alt="" width={62} height={62} />
            <img
              src={immutablelogo}
              className="logo phoenix"
              alt="Immutable Stack logo"
              width={96}
              height={96}
            />
          </span>
        </a>
        <p className="tagline">Elixir · Phoenix · React · Redux</p>
      </header>
      <Evolution />
      <main className="sections"></main>
    </>
  );
}

export default App;`;
  return generateFile({ filename, dir, content }, "gen_app_tsx");
};
export { gen_app_tsx };
