/**
 * Writes Home.tsx, the landing page every UI shows at /, once to lib/typescript/components.
 * Each UI's App renders it; mobile apps get Home.native.tsx (gen_mobile_app) instead.
 *
 * @module generators/init_react/gen_home_tsx
 * @example
 * ```ts
 * import { gen_home_tsx } from "@/generators/init_react/gen_home_tsx";
 * gen_home_tsx(appData);
 * ```
 */
import { join } from "@/utils/path";
import { generateFileOnce } from "@/generators/index";
import { AppData } from "@/readers/get_app_data";

const content = `/**
 * The landing page every UI shows at /: the hero, the evolution animation and the feature panels.
 * Mobile apps get Home.native.tsx instead. styles.css holds the shared --imm-* tokens and primitives
 * that Home.css depends on, so it is imported first.
 *
 * @module components/Home
 * @example
 * \`\`\`tsx
 * import { Home } from "@components/Home";
 * <Provider store={store}><Home /></Provider>;
 * \`\`\`
 */
import reactLogo from "./assets/react.svg";
import immutablelogo from "./assets/logo3.webp";
import { Evolution } from "./evolution/Evolution";
import "./styles.css";
import "./Home.css";

/** Feature panels go in <main>: <section className="panel"> with an <h2 className="panel-title"> */
const Home = () => (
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

export { Home };
`;

const gen_home_tsx = async ({ TypescriptDir }: AppData) =>
  generateFileOnce(
    { filename: "Home.tsx", dir: join(TypescriptDir, "components"), content },
    "gen_home_tsx",
  );

export { gen_home_tsx };
