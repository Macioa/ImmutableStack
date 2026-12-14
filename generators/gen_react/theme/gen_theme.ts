/**
 * Writes the shared lib/typescript/theme folder: one CSS file per theme, the derived tokens, and themes.ts for mobile and antd.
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

/** :root carries the default theme; every theme also answers to its data-theme name */
const selector = (name: string) =>
  name === DEFAULT_THEME ? `:root,\n:root[data-theme="${name}"]` : `:root[data-theme="${name}"]`;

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
  return `/* ${theme.label}. Generated from the theme data; switch with setTheme("${name}") from @theme/themes. */
${selector(name)} {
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
}

:root {
  color-scheme: var(--imm-color-scheme);
}
`;

const indexCss = () =>
  [`@import "./base.css";`, ...Object.keys(THEMES).map((name) => `@import "./${name}.css";`)].join(
    "\n",
  ) + "\n";

const themesTs = () => {
  const colors = Object.fromEntries(
    Object.entries(THEMES).map(([name, theme]) => [name, { label: theme.label, ...theme.colors }]),
  );
  return `/**
 * The UI themes: their plain colors (for mobile StyleSheets and antd) and the switch that sets data-theme on the page.
 *
 * @module theme/themes
 * @example
 * \`\`\`ts
 * import { setTheme, themeColors } from "@theme/themes";
 * setTheme("neo_brutalism");
 * const { accent } = themeColors();
 * \`\`\`
 */
export const THEMES = ${JSON.stringify(colors, null, 2)} as const;

export type ThemeName = keyof typeof THEMES;

/** The theme a page starts with, and the one mobile uses */
export const DEFAULT_THEME: ThemeName = "${DEFAULT_THEME}";

const STORAGE_KEY = "imm-theme";

const hasDom = () => typeof document !== "undefined";

const isTheme = (name: unknown): name is ThemeName => typeof name === "string" && name in THEMES;

/** The active theme: the page's data-theme on the web, DEFAULT_THEME elsewhere */
export const currentTheme = (): ThemeName => {
  const name = hasDom() ? document.documentElement.dataset.theme : undefined;
  return isTheme(name) ? name : DEFAULT_THEME;
};

/** The plain colors of a theme, the active one by default */
export const themeColors = (name: ThemeName = currentTheme()) => THEMES[name];

/** Applies a theme to the page and remembers it */
export const setTheme = (name: ThemeName) => {
  if (!hasDom()) return;
  document.documentElement.dataset.theme = name;
  localStorage.setItem(STORAGE_KEY, name);
};

/** Applies the remembered theme, or DEFAULT_THEME */
export const initTheme = () => {
  const saved = hasDom() ? localStorage.getItem(STORAGE_KEY) : null;
  setTheme(isTheme(saved) ? saved : DEFAULT_THEME);
};
`;
};

const gen_theme = async ({ LibDir }: AppData) => {
  const dir = join(LibDir, "lib/typescript/theme"),
    themeFiles = Object.entries(THEMES).map(([name, theme]) =>
      generateFile({ filename: `${name}.css`, dir, content: themeCss(name, theme) }),
    );
  return Promise.all([
    ...themeFiles,
    generateFile({ filename: "base.css", dir, content: baseCss }),
    generateFile({ filename: "index.css", dir, content: indexCss() }),
    generateFile({ filename: "themes.ts", dir, content: themesTs() }),
  ]);
};

export { gen_theme, DEFAULT_THEME };
