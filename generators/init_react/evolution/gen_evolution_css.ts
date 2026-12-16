/**
 * Writes the CSS for the evolution animation, once, to lib/typescript/components/evolution: every UI imports it.
 *
 * @module generators/init_react/evolution/gen_evolution_css
 * @example
 * ```ts
 * import { gen_evolution_css } from "@/generators/init_react/evolution/gen_evolution_css";
 * gen_evolution_css(appData, "ui");
 * ```
 */
import { join } from "@/utils/path";
import { generateFileOnce } from "@/generators/index";
import { AppData } from "@/readers/get_app_data";

/** Hero animation sizing */
const gen_evolution_css = async ({ TypescriptDir }: AppData, _uiName: string = "ui") => {
  const filename = "evolution.css",
    dir = join(TypescriptDir, "components/evolution"),
    content = `/* Square stage that fills what the header leaves of the screen, out to the screen edge on phones */
.evolution {
  flex: none;
  align-self: center;
  width: min(100vw, 100vh - 19.5rem, 860px);
  width: min(100vw, 100svh - 19.5rem, 860px);
  aspect-ratio: 1;
  margin-block: auto;
  cursor: pointer;
  touch-action: pan-y;
  user-select: none;
  -webkit-user-select: none;
  border-radius: var(--imm-radius-lg);
}

.evolution:focus-visible {
  outline: 2px solid var(--imm-cyan);
  outline-offset: -2px;
}

/* The glow reaches the artboard edge when it follows the cursor: fade it out instead of cutting it */
.evolution canvas {
  display: block;
  width: 100%;
  height: 100%;
  opacity: 0;
  filter: var(--imm-rive-filter); /* recolors the animation to the active theme */
  transition: opacity 0.4s;
  mask:
    linear-gradient(to right, transparent, #000 7% 93%, transparent),
    linear-gradient(transparent, #000 7% 93%, transparent);
  mask-composite: intersect;
}

.evolution canvas.ready {
  opacity: 1;
}

@media (max-height: 500px) and (orientation: landscape) {
  .evolution {
    width: min(100vw, 100svh - 11.5rem);
  }
}
`;
  return generateFileOnce({ filename, dir, content }, "gen_evolution_css");
};

export { gen_evolution_css };
