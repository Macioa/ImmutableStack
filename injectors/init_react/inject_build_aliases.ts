/**
 * Adds the shared TypeScript aliases to a UI's vite.config.ts and tsconfig.app.json, pointing at the core app's lib/typescript folders.
 *
 * The docs link Vite's template puts above the config's export is dropped.
 *
 * @module injectors/init_react/inject_build_aliases
 * @example
 * ```ts
 * import { inject_build_aliases } from "@/injectors/init_react/inject_build_aliases";
 * await inject_build_aliases(appData, "ui");
 * ```
 */
import path from "path";
import { inject_file, Injection, InjectType } from "../index";
import { AppData } from "../../readers/get_app_data";
import { SHARED_TS_ALIASES } from "../../utils/shared_typescript";
import { ui_dir } from "../shared/app_dirs";
import { DEFAULT_THEME } from "../../generators/gen_react/theme/gen_theme";

const viteAliases = (AppNameSnake: string) =>
  SHARED_TS_ALIASES.map(
    (dir) =>
      `      '@${dir}': path.resolve(import.meta.dirname, '../${AppNameSnake}/lib/typescript/${dir}'),`,
  ).join("\n");

const tsconfigPaths = (AppNameSnake: string) =>
  [
    `    "@theme/active": ["../${AppNameSnake}/lib/typescript/theme/${DEFAULT_THEME}.ts"]`,
    ...SHARED_TS_ALIASES.map(
      (dir) => `    "@${dir}/*": ["../${AppNameSnake}/lib/typescript/${dir}/*"]`,
    ),
  ].join(",\n");

/** @theme/active(.css) -> the one theme THEME names; listed before @theme so it matches first */
const themeAliases = (AppNameSnake: string) =>
  [".css", ""]
    .map(
      (ext) =>
        `      '@theme/active${ext}': path.resolve(import.meta.dirname, \`../${AppNameSnake}/lib/typescript/theme/\${THEME}${ext || ".ts"}\`),`,
    )
    .join("\n");

/** THEME in config/config.exs reaches the UI's .env as VITE_UI_THEME; a build's own env var wins */
const VITE_CONFIG_DOC = `/**
 * The UI's Vite config. Only one theme is bundled: THEME in config/config.exs, read as VITE_UI_THEME.
 *
 * @module vite.config
 */
`;

const THEME_CONST = `const THEME = loadEnv("", import.meta.dirname, "VITE_UI_").VITE_UI_THEME || "${DEFAULT_THEME}";

`;

/**
 * One copy of every package for the app and the shared lib/typescript code. Windows can reach
 * one file by two paths that differ only in drive-letter case, and any package left out
 * loads its own React through the other path.
 */
const DEDUPE_WORKSPACE_PACKAGES =
  "dedupe: Object.keys({ ...workspace.dependencies, ...workspace.devDependencies }),";

/** Ambient declarations in the shared code (e.g. auth's ithibati.d.ts) without triple-slash references */
const includeSharedDeclarations = (AppNameSnake: string): Injection => [
  InjectType.REPLACE,
  /"include":\s*\["src"\]/,
  `"include": ["src", "../${AppNameSnake}/lib/typescript/**/*.d.ts"]`,
];

const EXPORT_WITH_TEMPLATE_DOCS_LINK =
  /(?:\/\/ https:\/\/vite\.dev\/config\/?[^\n]*\n)?export\s+default\s+defineConfig/;

const inject_viteconfig = async (AppNameSnake: string, UiDir: string) => {
  const file = path.join(UiDir, "vite.config.ts"),
    injections: Injection[] = [
      [
        InjectType.AFTER,
        /export\s+default\s+defineConfig\(\{[\s\n]+plugins\:\s+\[react\(\)\]\,/,
        `\n
  resolve: {
    ${DEDUPE_WORKSPACE_PACKAGES}
    alias: {
${themeAliases(AppNameSnake)}
${viteAliases(AppNameSnake)}
      '@test': path.resolve(import.meta.dirname, 'src/test')
    }
  },
`,
      ],
      [
        InjectType.BEFORE,
        /import\s+react/,
        `${VITE_CONFIG_DOC}import path from 'path';\nimport { loadEnv } from 'vite';\nimport workspace from '../package.json' with { type: 'json' };\n`,
      ],
      [
        InjectType.REPLACE,
        EXPORT_WITH_TEMPLATE_DOCS_LINK,
        `${THEME_CONST}export default defineConfig`,
      ],
    ];

  return inject_file({ file, injections }, "inject_viteconfig");
};

const inject_tsconfig = async (AppNameSnake: string, UiDir: string) => {
  const file = path.join(UiDir, "tsconfig.app.json"),
    injections: Injection[] = [
      [
        InjectType.AFTER,
        /"compilerOptions":\s+\{/,
        `\n
  "paths": {
${tsconfigPaths(AppNameSnake)}
  },
`,
      ],
      [
        InjectType.REPLACE,
        /"types":\s*\["vite\/client"\]/,
        `"types": ["vite/client", "vitest/globals", "@testing-library/jest-dom/vitest"]`,
      ],
      includeSharedDeclarations(AppNameSnake),
    ];

  return inject_file({ file, injections }, "inject_tsconfig");
};

const inject_build_aliases = async ({ AppNameSnake, AppDir }: AppData, uiName: string = "ui") => {
  const UiDir = ui_dir({ AppNameSnake, AppDir }, uiName);
  return Promise.all([
    inject_viteconfig(AppNameSnake, UiDir),
    inject_tsconfig(AppNameSnake, UiDir),
  ]);
};

export { inject_viteconfig, inject_tsconfig, inject_build_aliases };
