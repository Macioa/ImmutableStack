/**
 * Writes the Evolution React component, which lazily loads the evolution animation into its host element.
 *
 * @module generators/init_react/evolution/gen_evolution_tsx
 * @example
 * ```ts
 * import { gen_evolution_tsx } from "@/generators/init_react/evolution/gen_evolution_tsx";
 * gen_evolution_tsx(appData, "ui");
 * ```
 */
import path from "path";
import { join } from "@/utils/path";
import { generateFile } from "@/generators/index";
import { AppData } from "@/readers/get_app_data";

/** Hero animation component */
const gen_evolution_tsx = async ({ AppNameSnake, AppDir }: AppData, uiName: string = "ui") => {
  const filename = "Evolution.tsx",
    dir = join(path.join(AppDir, `${AppNameSnake}_${uiName}`), "src/evolution"),
    content = `/**
 * The landing page's animated evolution canvas: mounts the Rive player into its host element.
 *
 * @module ${AppNameSnake}_${uiName}/evolution/Evolution
 * @example
 * \`\`\`tsx
 * import { Evolution } from "./evolution/Evolution";
 * <Evolution />;
 * \`\`\`
 */
import "./evolution.css";

/** The animation runtime loads after first paint. Used as a callback ref: returns a stop function. */
const loadEvolution = (host: HTMLElement | null) => {
  const abort = new AbortController(),
    started = import("./player").then(({ startEvolution }) =>
      abort.signal.aborted ? undefined : startEvolution(host),
    );
  return () => {
    abort.abort();
    void started.then((stop) => stop?.());
  };
};

export const Evolution = () => (
  <div
    className="evolution"
    role="img"
    tabIndex={0}
    aria-label="Evolution from a slime mold to the Immutable Stack logo. Left and right arrows step through it."
    ref={loadEvolution}
  >
    <canvas />
  </div>
);
`;
  return generateFile({ filename, dir, content }, "gen_evolution_tsx");
};

export { gen_evolution_tsx };
