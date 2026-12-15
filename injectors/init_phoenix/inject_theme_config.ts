/**
 * Adds the app-wide THEME setting to config/config.exs. The compile step writes it to every UI's .env as
 * VITE_UI_THEME, and each front end bundles only that theme.
 *
 * @module injectors/init_phoenix/inject_theme_config
 * @example
 * ```ts
 * import { inject_theme_config } from "@/injectors/init_phoenix/inject_theme_config";
 * await inject_theme_config(appData);
 * ```
 */
import { join } from "@/utils/path";
import { inject_file, Injection, InjectType } from "..";
import { AppData } from "@/readers/get_app_data";
import { DEFAULT_THEME, THEME_NAMES } from "@/generators/gen_react/theme/gen_theme";

const MARKER = "THEME:";

const themeConfig = (app: string) => `
# UI theme for every front end: each web UI bundles only this one (VITE_UI_THEME in its .env),
# and mobile reads EXPO_PUBLIC_UI_THEME in its own .env, so keep that in step.
# Options: ${THEME_NAMES.join(", ")}
config :${app}, :ui, ${MARKER} "${DEFAULT_THEME}"
`;

const withTheme = (app: string) => (content: string) =>
  content.includes(MARKER)
    ? content
    : content.replace(/import Config\n/, `import Config\n${themeConfig(app)}`);

const inject_theme_config = ({ UmbrellaDir, AppNameSnake }: AppData) => {
  const injections: Injection[] = [[InjectType.REPLACE, /[\s\S]*/, withTheme(AppNameSnake)]];
  return inject_file(
    { file: join(UmbrellaDir || "", "config/config.exs"), injections },
    "inject_theme_config",
  );
};

export { inject_theme_config };
