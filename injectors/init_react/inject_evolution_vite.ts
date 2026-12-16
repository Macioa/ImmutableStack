/**
 * Adds the shared Brotli assets plugin (apps/vite_brotli.mts) to a UI's vite.config.ts and tsconfig.node.json, and a Rive typings path to tsconfig.app.json. Runs after inject_build_aliases.
 *
 * @module injectors/init_react/inject_evolution_vite
 * @example
 * ```ts
 * import { inject_evolution_vite } from "@/injectors/init_react/inject_evolution_vite";
 * await inject_evolution_vite(appData, "ui");
 * ```
 */
import path from "path";
import { inject_file, Injection, InjectType } from "../index";
import { ui_dir } from "../shared/app_dirs";
import { AppData } from "../../readers/get_app_data";

const vite: Injection[] = [
  [
    InjectType.AFTER,
    /import \{ defineConfig \} from ['"]vite['"];?/,
    `\nimport { brotliAssets } from "../vite_brotli.mts";`,
  ],
  [InjectType.REPLACE, /plugins:\s*\[react\(\)\]/, "plugins: [react(), brotliAssets()]"],
];

const tsconfigNode: Injection[] = [
  [
    InjectType.REPLACE,
    /"include":\s*\["vite\.config\.ts"\]/,
    `"include": ["vite.config.ts", "../vite_brotli.mts"]`,
  ],
];

/** Rive's package.json names a typings file it does not ship */
const tsconfigApp: Injection[] = [
  [
    InjectType.AFTER,
    /"paths":\s*\{/,
    `\n    "@rive-app/canvas-advanced-lite": ["../node_modules/@rive-app/canvas-advanced-lite/rive_advanced.mjs.d.ts"],`,
  ],
];

/** Runs after inject_build_aliases, which adds the paths and matches the plain plugins list */
const inject_evolution_vite = async ({ AppNameSnake, AppDir }: AppData, uiName: string = "ui") => {
  const UiDir = ui_dir({ AppNameSnake, AppDir }, uiName),
    inject = (file: string, injections: Injection[]) =>
      inject_file({ file: path.join(UiDir, file), injections }, "inject_evolution_vite");
  return Promise.all([
    inject("vite.config.ts", vite),
    inject("tsconfig.node.json", tsconfigNode),
    inject("tsconfig.app.json", tsconfigApp),
  ]);
};

export { inject_evolution_vite };
