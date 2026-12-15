/**
 * Writes index.css, the base styles of a UI.
 *
 * @module generators/init_react/gen_index_css
 * @example
 * ```ts
 * import { gen_index_css } from "@/generators/init_react/gen_index_css";
 * gen_index_css(appData, "ui");
 * ```
 */
import path from "path";
import { join } from "../../utils/path";
import { generateFile } from "..";
import { AppData } from "../../readers/get_app_data";

/** Page base for a UI. The --imm-* tokens come from the active theme in lib/typescript/theme. */
const gen_index_css = async ({ AppNameSnake, AppDir }: AppData, uiName: string = "ui") => {
  const UiDir = path.join(AppDir, `${AppNameSnake}_${uiName}`),
    filename = "index.css",
    dir = join(UiDir, "/src/"),
    content = `/* Page base. Tokens (--imm-*) come from the active theme in lib/typescript/theme. */
:root {
  font: 400 16px/1.5 var(--imm-font-body);
  color: var(--imm-text);
  background: var(--imm-page-bg);
  font-synthesis: none;
  text-rendering: optimizeLegibility;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
  -webkit-text-size-adjust: 100%;
  text-size-adjust: 100%;
}

*,
*::before,
*::after {
  box-sizing: border-box;
}

body {
  min-width: 320px;
  min-height: 100vh;
  min-height: 100dvh;
  margin: 0;
  background: var(--imm-page-bg);
}

/* Glow behind the content on its own fixed layer: the compositor scrolls past it
   without repainting (background-attachment: fixed repaints, and iOS ignores it) */
body::before {
  content: "";
  position: fixed;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  background:
    radial-gradient(
      ellipse 60% 40% at 15% 0%,
      color-mix(in srgb, var(--imm-cyan) 12%, transparent),
      transparent 70%
    ),
    radial-gradient(
      ellipse 50% 40% at 90% 10%,
      color-mix(in srgb, var(--imm-purple) 12%, transparent),
      transparent 70%
    ),
    radial-gradient(
      ellipse 70% 50% at 50% 100%,
      color-mix(in srgb, var(--imm-orange) 8%, transparent),
      transparent 70%
    );
}

#root {
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  min-height: 100svh;
  max-width: 1280px;
  margin: 0 auto;
  padding: clamp(1rem, 4vw, 2rem);
  padding-bottom: max(2rem, env(safe-area-inset-bottom));
  text-align: center;
}

h1,
h2,
h3,
p {
  margin: 0;
}

a {
  color: var(--imm-cyan);
  text-decoration: inherit;
}

img {
  max-width: 100%;
  height: auto;
}

@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
  }
}
`;
  return generateFile({ filename, dir, content }, "gen_index_css");
};

export { gen_index_css };
