/**
 * The token values of every UI theme: one source for the web CSS variables and the mobile color objects.
 *
 * @module generators/gen_react/theme/theme_data
 * @example
 * ```ts
 * import { THEMES } from "@/generators/gen_react/theme/theme_data";
 * const { colors } = THEMES.business_slate;
 * ```
 */

/** Plain colors: CSS variables on the web and StyleSheet values on mobile */
type ThemeColors = {
  dark: boolean;
  bg: string;
  surface: string;
  surface2: string;
  sunken: string;
  text: string;
  strong: string;
  muted: string;
  accent: string;
  accent2: string;
  accent3: string;
  success: string;
  danger: string;
  warn: string;
  info: string;
  highlight: string;
  onAccent: string;
  line: string;
  lineStrong: string;
};

/** Web-only look: radii, borders, shadows, fonts, and optional overrides of the derived gradients */
type ThemeStyle = {
  radiusSm: string;
  radius: string;
  radiusLg: string;
  borderWidth: string;
  lineWidth?: string;
  borderStyle: string;
  glowSm: string;
  glow: string;
  glowHot: string;
  blur: string;
  fontDisplay: string;
  fontBody: string;
  pageBg: string;
  riveFilter: string;
  brand?: string;
  accentFill?: string;
  accentHot?: string;
  surfaceFill?: string;
};

type Theme = { label: string; colors: ThemeColors; style: ThemeStyle };

const SANS = `system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`;

const solid = (color: string) => `linear-gradient(${color}, ${color})`;

const THEMES: Record<string, Theme> = {
  default: {
    label: "Immutable Neon",
    colors: {
      dark: true,
      bg: "#0d0d1a",
      surface: "#1a1a2e",
      surface2: "#16213e",
      sunken: "rgba(13, 13, 26, 0.55)",
      text: "rgba(255, 255, 255, 0.87)",
      strong: "#e6fbff",
      muted: "rgba(230, 251, 255, 0.55)",
      accent: "#61dafb",
      accent2: "#b300ff",
      accent3: "#ff4500",
      success: "#3ef0a0",
      danger: "#ff6b81",
      warn: "#faad14",
      info: "#2a6df4",
      highlight: "#ffd479",
      onAccent: "#0d0d1a",
      line: "rgba(97, 218, 251, 0.25)",
      lineStrong: "rgba(97, 218, 251, 0.5)",
    },
    style: {
      radiusSm: "8px",
      radius: "12px",
      radiusLg: "16px",
      borderWidth: "1.5px",
      lineWidth: "1px",
      borderStyle: "solid",
      glowSm: "0 0 10px rgba(97, 218, 251, 0.35)",
      glow: "0 0 18px rgba(97, 218, 251, 0.3), 0 0 36px rgba(255, 69, 0, 0.15)",
      glowHot: "0 0 16px rgba(255, 69, 0, 0.45)",
      blur: "none",
      fontDisplay: `Copperplate, "Copperplate Gothic Bold", "Copperplate Gothic", Cinzel, "Arial Black", serif`,
      fontBody: SANS,
      pageBg: "#242424",
      riveFilter: "none",
    },
  },
  business_slate: {
    label: "Business Slate",
    colors: {
      dark: false,
      bg: "#eef0f3",
      surface: "#ffffff",
      surface2: "#f8fafc",
      sunken: "#f1f5f9",
      text: "#334155",
      strong: "#0f172a",
      muted: "#64748b",
      accent: "#475569",
      accent2: "#94a3b8",
      accent3: "#1e40af",
      success: "#15803d",
      danger: "#b91c1c",
      warn: "#b45309",
      info: "#1e40af",
      highlight: "#92400e",
      onAccent: "#ffffff",
      line: "#e2e8f0",
      lineStrong: "#cbd5e1",
    },
    style: {
      radiusSm: "4px",
      radius: "6px",
      radiusLg: "8px",
      borderWidth: "1px",
      borderStyle: "solid",
      glowSm: "0 1px 2px rgba(15, 23, 42, 0.06)",
      glow: "0 1px 2px rgba(15, 23, 42, 0.06), 0 2px 8px rgba(15, 23, 42, 0.05)",
      glowHot: "0 2px 10px rgba(15, 23, 42, 0.12)",
      blur: "none",
      fontDisplay: `"Inter", ${SANS}`,
      fontBody: `"Inter", ${SANS}`,
      pageBg: "#eef0f3",
      riveFilter: "grayscale(1) contrast(1.1)",
      brand: solid("#cbd5e1"),
      accentFill: solid("#334155"),
      accentHot: solid("#1e40af"),
    },
  },
  schoolyard_chalk: {
    label: "Schoolyard Chalk",
    colors: {
      dark: true,
      bg: "#2a4d38",
      surface: "#2f5940",
      surface2: "#2a4d38",
      sunken: "rgba(20, 40, 28, 0.5)",
      text: "#f4f1e6",
      strong: "#ffffff",
      muted: "rgba(244, 241, 230, 0.6)",
      accent: "#ffd800",
      accent2: "#f4f1e6",
      accent3: "#ffb000",
      success: "#b8f5a0",
      danger: "#ff9a8a",
      warn: "#ffd800",
      info: "#9fd3ff",
      highlight: "#ffd800",
      onAccent: "#1a1a1a",
      line: "rgba(244, 241, 230, 0.35)",
      lineStrong: "rgba(244, 241, 230, 0.6)",
    },
    style: {
      radiusSm: "3px",
      radius: "4px",
      radiusLg: "6px",
      borderWidth: "2px",
      borderStyle: "dashed",
      glowSm: "0 0 0 2px rgba(244, 241, 230, 0.15)",
      glow: "0 0 0 6px #8b5a2b, 0 0 0 9px #5c3a1a",
      glowHot: "0 0 12px rgba(255, 216, 0, 0.45)",
      blur: "none",
      fontDisplay: `"Segoe Print", "Chalkboard SE", "Comic Sans MS", cursive`,
      fontBody: `"Chalkboard SE", "Comic Sans MS", "Segoe Print", cursive`,
      pageBg: "radial-gradient(circle at 30% 20%, #3d6b4f, #2a4d38 70%)",
      riveFilter: "grayscale(1) brightness(1.8) contrast(1.2)",
      brand: solid("rgba(244, 241, 230, 0.6)"),
      accentFill: solid("#ffd800"),
      accentHot: solid("#ffb000"),
    },
  },
  neo_brutalism: {
    label: "Neo-Brutalism",
    colors: {
      dark: false,
      bg: "#fff3d6",
      surface: "#ffffff",
      surface2: "#ffffff",
      sunken: "#fef08a",
      text: "#000000",
      strong: "#000000",
      muted: "#333333",
      accent: "#ff5ca8",
      accent2: "#3b82f6",
      accent3: "#22c55e",
      success: "#16a34a",
      danger: "#ef4444",
      warn: "#f59e0b",
      info: "#3b82f6",
      highlight: "#000000",
      onAccent: "#000000",
      line: "#000000",
      lineStrong: "#000000",
    },
    style: {
      radiusSm: "0px",
      radius: "0px",
      radiusLg: "0px",
      borderWidth: "3px",
      borderStyle: "solid",
      glowSm: "3px 3px 0 #000",
      glow: "6px 6px 0 #000",
      glowHot: "6px 6px 0 #ff5ca8",
      blur: "none",
      fontDisplay: `"Arial Black", Impact, sans-serif`,
      fontBody: `"Arial", ${SANS}`,
      pageBg: "#fff3d6",
      riveFilter: "saturate(1.8) contrast(1.3)",
      brand: solid("#000"),
      accentFill: solid("#ff5ca8"),
      accentHot: solid("#3b82f6"),
      surfaceFill: solid("#ffffff"),
    },
  },
  frosted_glass: {
    label: "Frosted Dark Glass",
    colors: {
      dark: true,
      bg: "#070b14",
      surface: "rgba(255, 255, 255, 0.07)",
      surface2: "rgba(255, 255, 255, 0.04)",
      sunken: "rgba(255, 255, 255, 0.04)",
      text: "rgba(226, 232, 240, 0.9)",
      strong: "#ffffff",
      muted: "rgba(226, 232, 240, 0.5)",
      accent: "#67e8f9",
      accent2: "#a78bfa",
      accent3: "#f0abfc",
      success: "#5eead4",
      danger: "#fda4af",
      warn: "#fcd34d",
      info: "#67e8f9",
      highlight: "#fcd34d",
      onAccent: "#070b14",
      line: "rgba(255, 255, 255, 0.12)",
      lineStrong: "rgba(255, 255, 255, 0.24)",
    },
    style: {
      radiusSm: "12px",
      radius: "16px",
      radiusLg: "22px",
      borderWidth: "1px",
      borderStyle: "solid",
      glowSm: "0 4px 16px rgba(0, 0, 0, 0.35)",
      glow: "0 8px 32px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.12)",
      glowHot: "0 0 24px rgba(167, 139, 250, 0.45)",
      blur: "blur(18px) saturate(140%)",
      fontDisplay: `"Segoe UI Variable", ${SANS}`,
      fontBody: `"Segoe UI Variable", ${SANS}`,
      pageBg:
        "radial-gradient(circle at 15% 20%, #6d28d9 0, transparent 40%), radial-gradient(circle at 85% 80%, #0891b2 0, transparent 45%), #070b14",
      riveFilter: "hue-rotate(20deg) saturate(1.2) brightness(1.1)",
      brand: solid("rgba(255, 255, 255, 0.16)"),
    },
  },
  eink_swiss: {
    label: "E-Ink / Swiss Minimal",
    colors: {
      dark: false,
      bg: "#f7f7f2",
      surface: "#f7f7f2",
      surface2: "#f7f7f2",
      sunken: "#efefe8",
      text: "#111111",
      strong: "#000000",
      muted: "#6b6b6b",
      accent: "#111111",
      accent2: "#6b6b6b",
      accent3: "#e10600",
      success: "#111111",
      danger: "#e10600",
      warn: "#e10600",
      info: "#111111",
      highlight: "#e10600",
      onAccent: "#f7f7f2",
      line: "#111111",
      lineStrong: "#111111",
    },
    style: {
      radiusSm: "0px",
      radius: "0px",
      radiusLg: "0px",
      borderWidth: "1px",
      borderStyle: "solid",
      glowSm: "none",
      glow: "none",
      glowHot: "none",
      blur: "none",
      fontDisplay: `"Helvetica Neue", Helvetica, Arial, sans-serif`,
      fontBody: `"Helvetica Neue", Helvetica, Arial, sans-serif`,
      pageBg: "#f7f7f2",
      riveFilter: "grayscale(1) contrast(1.6)",
      brand: solid("#111"),
      accentFill: solid("#111"),
      accentHot: solid("#e10600"),
      surfaceFill: solid("#f7f7f2"),
    },
  },
  cozy_clay: {
    label: "Cozy Pastel / Soft Clay",
    colors: {
      dark: false,
      bg: "#f6efe9",
      surface: "#fbf6f1",
      surface2: "#f8f0e8",
      sunken: "#f1e6dc",
      text: "#5b4a42",
      strong: "#3d2f29",
      muted: "#9b8a80",
      accent: "#f4a6a0",
      accent2: "#a9d8c4",
      accent3: "#c7b8ea",
      success: "#7cc4a4",
      danger: "#e58c8a",
      warn: "#e8b86b",
      info: "#9ec5e8",
      highlight: "#c0785a",
      onAccent: "#3d2f29",
      line: "rgba(176, 150, 130, 0.25)",
      lineStrong: "rgba(176, 150, 130, 0.45)",
    },
    style: {
      radiusSm: "14px",
      radius: "20px",
      radiusLg: "28px",
      borderWidth: "0px",
      borderStyle: "solid",
      glowSm: "4px 4px 10px rgba(176, 150, 130, 0.3), -4px -4px 10px rgba(255, 255, 255, 0.9)",
      glow: "8px 8px 18px rgba(176, 150, 130, 0.35), -8px -8px 18px rgba(255, 255, 255, 0.9)",
      glowHot:
        "inset 4px 4px 10px rgba(176, 150, 130, 0.35), inset -4px -4px 10px rgba(255, 255, 255, 0.9)",
      blur: "none",
      fontDisplay: `"Nunito", "Segoe UI Rounded", ${SANS}`,
      fontBody: `"Nunito", "Segoe UI Rounded", ${SANS}`,
      pageBg: "#f6efe9",
      riveFilter: "saturate(0.55) sepia(0.25) brightness(1.15)",
      accentFill: "linear-gradient(90deg, #f9c7b8, #f4a6a0)",
    },
  },
};

export type { Theme, ThemeColors, ThemeStyle };
export { THEMES };
