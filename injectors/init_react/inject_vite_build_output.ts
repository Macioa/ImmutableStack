/**
 * Sets a UI's Vite base path, a dev port not used by the project's other UIs, and a build output in the web app's priv/static/<ui>.
 *
 * @module injectors/init_react/inject_vite_build_output
 * @example
 * ```ts
 * import { inject_vite_build_output } from "@/injectors/init_react/inject_vite_build_output";
 * await inject_vite_build_output(appData, "ui");
 * ```
 */
import path from "path";
import { existsSync, readdirSync, readFileSync } from "fs";
import { inject_file, Injection, InjectType } from "../index";
import { ui_dir } from "../shared/app_dirs";
import { AppData } from "../../readers/get_app_data";

const VITE_DEFAULT_PORT = 5173;

/** A UI with no port set (made before ports were assigned) runs on Vite's default */
const vitePort = (configFile: string) =>
  Number(
    readFileSync(configFile, "utf8").match(/server:\s*\{\s*port:\s*(\d+)/)?.[1] ||
      VITE_DEFAULT_PORT,
  );

/** Dev ports already given to this project's other UIs */
const usedVitePorts = (AppDir: string, UiDir: string) =>
  readdirSync(AppDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(AppDir, entry.name, "vite.config.ts"))
    .filter((file) => existsSync(file) && path.dirname(file) !== UiDir)
    .map(vitePort);

/** The first UI keeps Vite's default; each added UI takes the next port, so two UIs never share one */
const nextVitePort = (AppDir: string, UiDir: string) => {
  const used = usedVitePorts(AppDir, UiDir);
  return used.length ? Math.max(...used) + 1 : VITE_DEFAULT_PORT;
};

/** Picks the UI's preferred dev port; Vite still moves to a free port if another project holds this one */
const inject_vite_build_output = async (
  { AppNameSnake, AppDir }: AppData,
  uiName: string = "ui",
) => {
  const UiDir = ui_dir({ AppNameSnake, AppDir }, uiName),
    file = path.join(UiDir, "vite.config.ts"),
    port = nextVitePort(AppDir, UiDir),
    injections: Injection[] = [
      [
        InjectType.AFTER,
        /export\s+default\s+defineConfig\(\{/,
        `\n
  base: "/${uiName}/",
  server: { port: ${port} },
  build: {
    outDir: '../${AppNameSnake}_web/priv/static/${uiName}',
    assetsDir: 'assets',
  },
`,
      ],
    ];

  return inject_file({ file, injections }, "inject_vite_build_output");
};

export { inject_vite_build_output };
