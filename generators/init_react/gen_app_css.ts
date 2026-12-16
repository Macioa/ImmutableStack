/**
 * Writes Home.css, the landing page styles, once to lib/typescript/components: every UI's Home imports it.
 *
 * @module generators/init_react/gen_app_css
 * @example
 * ```ts
 * import { gen_app_css } from "@/generators/init_react/gen_app_css";
 * gen_app_css(appData, "ui");
 * ```
 */
import { join } from "../../utils/path";
import { generateFileOnce } from "..";
import { AppData } from "../../readers/get_app_data";

const gen_app_css = async ({ TypescriptDir }: AppData, _uiName: string = "ui") => {
  const filename = "Home.css",
    dir = join(TypescriptDir, "components"),
    content = `/* Hero: matches immutablestack.com (Copperplate title, animated gradient, layered logo) */
.hero {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.5rem;
  padding-block: clamp(0.5rem, 2vh, 1.5rem) clamp(0.5rem, 2vh, 1.25rem);
}

.banner {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: clamp(0.25rem, 1vh, 0.75rem);
  color: inherit;
  border-radius: var(--imm-radius-lg);
}

.banner:focus-visible {
  outline: 2px solid var(--imm-cyan);
  outline-offset: 8px;
}

.immutable {
  font-family: var(--imm-font-display);
  font-weight: 700;
  font-size: clamp(1.35rem, min(6.4vw, 8vh), 4rem);
  line-height: 1.05;
  letter-spacing: 0.01em;
  background: linear-gradient(
    270deg,
    var(--imm-orange),
    var(--imm-purple),
    var(--imm-cyan)
  );
  background-size: 800% 800%;
  -webkit-background-clip: text;
  background-clip: text;
  -webkit-text-fill-color: transparent;
  color: transparent;
}

.tagline {
  font-family: var(--imm-font-display);
  font-size: clamp(0.8rem, 2.4vw, 1rem);
  letter-spacing: 0.35em;
  text-transform: uppercase;
  text-wrap: balance;
  color: var(--imm-muted);
}

.hero .tagline {
  opacity: 0;
  transition: opacity 0.4s ease;
}

.hero:hover .tagline,
.hero:focus-within .tagline {
  opacity: 1;
}

.logo-overlay-container {
  position: relative;
  display: block;
  width: clamp(40px, min(11vw, 12vh), 96px);
  aspect-ratio: 1;
  filter: var(--imm-rive-filter); /* recolors the logo images like the Rive art */
}

.logo {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
  transition:
    filter 0.3s,
    transform 0.3s;
}

/* The React atom sits inside the Immutable mark, offset like the reference */
.logo.react {
  z-index: 1;
  inset: 16% 17.5% 19% 17.5%;
  width: 65%;
  height: 65%;
}

.logo.phoenix {
  z-index: 2;
}

.banner:hover .logo.phoenix,
.banner:focus-visible .logo.phoenix {
  filter: drop-shadow(0 0 3em color-mix(in srgb, var(--imm-purple) 55%, transparent));
  transform: scale(1.12);
}

@media (prefers-reduced-motion: no-preference) {
  .immutable {
    animation: move-background 25s ease infinite;
  }

  .logo.react {
    animation: logo-spin 20s linear infinite;
  }

  /* The pulsing glow lives on a pseudo layer so the spinning image is never re-filtered */
  .logo-overlay-container::before {
    content: "";
    position: absolute;
    inset: 22%;
    border-radius: 50%;
    background: radial-gradient(
      circle,
      color-mix(in srgb, var(--imm-cyan) 45%, transparent),
      transparent 70%
    );
    animation: glow-pulse 5s ease-in-out infinite;
    will-change: opacity, transform;
  }
}

@keyframes move-background {
  0%,
  100% {
    background-position: 0% 50%;
  }
  50% {
    background-position: 100% 50%;
  }
}

@keyframes logo-spin {
  to {
    transform: rotate(360deg);
  }
}

@keyframes glow-pulse {
  0%,
  100% {
    opacity: 0.55;
    transform: scale(1);
  }
  50% {
    opacity: 1;
    transform: scale(1.25);
  }
}

/* Content panels */
.sections {
  display: grid;
  gap: clamp(1rem, 3vw, 2rem);
}

.panel {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
  padding: clamp(1rem, 3vw, 2rem);
  border: var(--imm-line-width) var(--imm-border-style) var(--imm-line);
  border-radius: var(--imm-radius-lg);
  background: color-mix(in srgb, var(--imm-navy-2) 45%, transparent);
  box-shadow: var(--imm-glow-sm);
  backdrop-filter: var(--imm-blur);
}

.panel-title {
  align-self: center;
  padding-bottom: 0.5rem;
  font-family: var(--imm-font-display);
  font-size: clamp(1.25rem, 3vw, 1.75rem);
  font-weight: 700;
  letter-spacing: 0.08em;
  color: var(--imm-text-strong);
  background: var(--imm-accent) bottom center / 48px 2px no-repeat;
}

/* Landscape phones: a compact hero keeps the panels above the fold */
@media (max-height: 500px) and (orientation: landscape) {
  .hero {
    padding-block: 0 0.25rem;
  }

  .banner {
    gap: 0.25rem;
  }

  .immutable {
    font-size: clamp(1.5rem, 8vh, 2rem);
  }
}

@media (min-width: 1100px) {
  .sections {
    grid-template-columns: 3fr 2fr;
    align-items: start;
  }
}
`;
  return generateFileOnce({ filename, dir, content }, "gen_app_css");
};
export { gen_app_css };
