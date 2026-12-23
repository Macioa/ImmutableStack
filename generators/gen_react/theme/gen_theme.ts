/**
 * Writes the shared lib/typescript/theme folder: a CSS and a TS file per theme. Each front end bundles only the one
 * its THEME setting names, through the @theme/active alias (Vite on the web, Metro on mobile).
 *
 * @module generators/gen_react/theme/gen_theme
 * @example
 * ```ts
 * import { gen_theme } from "@/generators/gen_react/theme/gen_theme";
 * await gen_theme(appData);
 * ```
 */
import { generateFile } from "@/generators/gen_react";
import { join } from "@/utils/path";
import { AppData } from "@/readers/get_app_data";
import { THEMES, Theme } from "./theme_data";

const DEFAULT_THEME = "default";

/** Every theme name, for the THEME setting's comment and validation */
const THEME_NAMES = Object.keys(THEMES);

/** The --imm-* variables a theme sets, skipping the optional overrides it leaves out */
const themeVars = ({ colors, style }: Theme): [string, string | undefined][] => [
  ["cyan", colors.accent],
  ["purple", colors.accent2],
  ["orange", colors.accent3],
  ["ink", colors.bg],
  ["navy", colors.surface],
  ["navy-2", colors.surface2],
  ["text", colors.text],
  ["text-strong", colors.strong],
  ["muted", colors.muted],
  ["danger", colors.danger],
  ["success", colors.success],
  ["warn", colors.warn],
  ["info", colors.info],
  ["highlight", colors.highlight],
  ["on-accent", colors.onAccent],
  ["line", colors.line],
  ["line-strong", colors.lineStrong],
  ["surface-sunken", colors.sunken],
  ["page-bg", style.pageBg],
  ["glow-sm", style.glowSm],
  ["glow", style.glow],
  ["glow-hot", style.glowHot],
  ["blur", style.blur],
  ["radius-sm", style.radiusSm],
  ["radius", style.radius],
  ["radius-lg", style.radiusLg],
  ["border-width", style.borderWidth],
  ["border-style", style.borderStyle],
  ["line-width", style.lineWidth ?? style.borderWidth],
  ["font-display", style.fontDisplay],
  ["font-body", style.fontBody],
  ["rive-filter", style.riveFilter],
  ["color-scheme", colors.dark ? "dark" : "light"],
  ["brand", style.brand],
  ["accent", style.accentFill],
  ["accent-hot", style.accentHot],
  ["surface", style.surfaceFill],
];

const themeCss = (name: string, theme: Theme) => {
  const lines = themeVars(theme)
    .filter(([_, value]) => value !== undefined)
    .map(([key, value]) => `  --imm-${key}: ${value};`);
  return `/* ${theme.label} (${name}). Bundled when THEME is "${name}"; imported as @theme/active.css. */
@import "./base.css";

:root {
${lines.join("\n")}
}
`;
};

/** Gradients built from the raw colors; a theme overrides any of them by name */
const baseCss = `/* Derived tokens shared by every theme. Raw colors live in the theme files. */
:root {
  --imm-surface: linear-gradient(135deg, var(--imm-navy) 0%, var(--imm-navy-2) 100%);
  --imm-brand: linear-gradient(135deg, var(--imm-cyan), var(--imm-orange), var(--imm-purple));
  --imm-accent: linear-gradient(90deg, var(--imm-cyan), var(--imm-purple));
  --imm-accent-hot: linear-gradient(90deg, var(--imm-purple), var(--imm-orange));
  --imm-rule: linear-gradient(90deg, transparent, var(--imm-cyan), var(--imm-purple), transparent);
  --imm-ease: 0.2s ease;
  --imm-font-mono: ui-monospace, Consolas, Menlo, monospace;
  color-scheme: var(--imm-color-scheme);
}
`;

const themeTs = (name: string, theme: Theme) => `/**
 * The ${theme.label} theme's plain colors, for antd and mobile StyleSheets. Imported as @theme/active
 * when THEME is "${name}", so a front end bundles only its own theme.
 *
 * @module theme/${name}
 * @example
 * \`\`\`ts
 * import { colors } from "@theme/active";
 * const { accent } = colors;
 * \`\`\`
 */
export const theme = "${name}";

export const colors = ${JSON.stringify({ label: theme.label, ...theme.colors }, null, 2)} as const;
`;

const gen_theme = async ({ LibDir }: AppData) => {
  const dir = join(LibDir, "lib/typescript/theme"),
    themeFiles = Object.entries(THEMES).flatMap(([name, theme]) => [
      generateFile({ filename: `${name}.css`, dir, content: themeCss(name, theme) }),
      generateFile({ filename: `${name}.ts`, dir, content: themeTs(name, theme) }),
    ]);
  return Promise.all([
    ...themeFiles,
    generateFile({ filename: "base.css", dir, content: baseCss }),
  ]);
};

export { gen_theme, DEFAULT_THEME, THEME_NAMES };
