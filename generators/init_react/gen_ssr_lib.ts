/**
 * Writes the shared SSR library every Vite UI uses: createRoot, render and the ssrConfig Vite plugin.
 *
 * @module generators/init_react/gen_ssr_lib
 * @example
 * ```ts
 * import { gen_ssr_lib } from "@/generators/init_react/gen_ssr_lib";
 * gen_ssr_lib(appData);
 * ```
 */
import { join } from "../../utils/path";
import { generateFile } from "../index";
import { AppData } from "../../readers/get_app_data";

/**
 * Shared SSR support for every Vite UI: `pnpm run build:ssr` in a UI folder builds it into
 * dist-ssr/ for a Node SSR server. The flat build Phoenix serves is unchanged.
 */
const client_ts = `/**
 * react-dom/client for a UI's main.tsx: createRoot hydrates the server-rendered HTML when the
 * page holds it, and mounts fresh otherwise.
 *
 * @module ssr/client
 * @example
 * \`\`\`tsx
 * import { createRoot } from "@ssr/client";
 * createRoot(document.getElementById("root")!).render(<App />);
 * \`\`\`
 */
import { createRoot as mountRoot, hydrateRoot } from "react-dom/client";
import type { ReactNode } from "react";

export * from "react-dom/client";

type Root = ReturnType<typeof mountRoot>;

/** Hydrates on the first render(), then becomes the real root */
const hydratingRoot = (
  container: Element,
  options?: Parameters<typeof mountRoot>[1],
): Root => {
  const root = {
    render: (app: ReactNode) =>
      void Object.assign(root, hydrateRoot(container, app, options)),
    unmount: () => undefined,
  };
  return root as unknown as Root;
};

/**
 * Stands in for react-dom/client in a UI's main.tsx in SSR builds only (see vite.ts).
 * An empty root (the server's fallback page) mounts fresh.
 */
export const createRoot: typeof mountRoot = (container, options) =>
  container instanceof Element && container.hasChildNodes()
    ? hydratingRoot(container, options)
    : mountRoot(container, options);
`;

const render_tsx = `/**
 * Renders a UI's App to an HTML string for server-side rendering, the way its main.tsx mounts it.
 *
 * @module ssr/render
 * @example
 * \`\`\`tsx
 * import { render } from "@ssr/render";
 * const html = render(App);
 * \`\`\`
 */
import { StrictMode, type ComponentType } from "react";
import { renderToString } from "react-dom/server";

/** Mirrors a UI's main.tsx. Effects never run in renderToString, so module-level stores stay untouched. */
export const render = (App: ComponentType): string =>
  renderToString(
    <StrictMode>
      <App />
    </StrictMode>,
  );
`;

const vite_ts = `/**
 * Vite config for a UI's server-side rendering build: the SSR outlet marker and a plugin that
 * serves a virtual server entry rendering the UI's App.
 *
 * @module ssr/vite
 * @example
 * \`\`\`ts
 * import { ssrConfig, SSR_OUTLET } from "@ssr/vite";
 * const config = ssrConfig(uiConfig, { uiRoot: __dirname });
 * \`\`\`
 */
import path from "path";
import { mergeConfig, type Plugin, type UserConfig } from "vite";

export const SSR_OUTLET = "<!--ssr-outlet-->";
const SERVER_ENTRY = "virtual:ssr-entry";
const here = import.meta.dirname;
const posix = (file: string) => file.replace(/\\\\/g, "/");

type SsrOptions = { uiRoot: string; outDir: string; ssr: boolean };

/**
 * Builds a UI unchanged except: main.tsx hydrates, index.html gets an outlet,
 * and the server build renders the UI's App
 */
const ssrPlugin = ({ uiRoot }: SsrOptions): Plugin => {
  const main = posix(path.join(uiRoot, "src/main.tsx"));
  return {
    name: "immutable-ssr",
    enforce: "pre",
    resolveId: (id, importer) =>
      (id === "react-dom/client" &&
        importer &&
        posix(importer) === main &&
        path.join(here, "client.ts")) ||
      (id === SERVER_ENTRY && \`\\0\${SERVER_ENTRY}\`) ||
      null,
    load: (id) =>
      id === \`\\0\${SERVER_ENTRY}\`
        ? [
            \`import App from "\${posix(path.join(uiRoot, "src/App.tsx"))}";\`,
            \`import { render as renderApp } from "\${posix(path.join(here, "render.tsx"))}";\`,
            \`export const render = () => renderApp(App);\`,
          ].join("\\n")
        : null,
    transformIndexHtml: {
      order: "pre",
      handler: (html) =>
        html.replace(
          '<div id="root"></div>',
          \`<div id="root">\${SSR_OUTLET}</div>\`,
        ),
    },
  };
};

/** A UI's vite config, retargeted to an SSR client or server build in outDir */
export const ssrConfig = (ui: UserConfig, options: SsrOptions): UserConfig =>
  mergeConfig(ui, {
    root: options.uiRoot,
    configFile: false,
    plugins: [ssrPlugin(options)],
    build: {
      outDir: options.outDir,
      emptyOutDir: true,
      copyPublicDir: !options.ssr,
      ssr: options.ssr,
      ...(options.ssr && {
        rolldownOptions: { input: { "entry-server": SERVER_ENTRY } },
      }),
    },
    /** One self-contained server bundle: CSS and asset imports from packages resolve at build time */
    ssr: { noExternal: true },
  });
`;

const build_ts = `/**
 * Builds a UI's server-side rendering bundle with Vite and writes the rendered page into its
 * index.html at the SSR outlet.
 *
 * @module ssr/build
 * @example
 * \`\`\`sh
 * node lib/typescript/ssr/build.ts apps/my_app_ui
 * \`\`\`
 */
import path from "node:path";
import { writeFile } from "node:fs/promises";
import { build, loadConfigFromFile, type UserConfig } from "vite";
import { ssrConfig, SSR_OUTLET } from "./vite.ts";

/**
 * Run from a UI folder: builds it for SSR into dist-ssr/ (the flat build is untouched).
 *   dist-ssr/client     hydrating assets + index.html with the outlet
 *   dist-ssr/server     entry-server.js exporting render()
 *   dist-ssr/ssr.json   what a server needs to serve it
 */
const uiRoot = process.cwd();
const outDir = path.join(uiRoot, "dist-ssr");

/** Loaded fresh per build: UI plugins keep per-build state */
const uiConfig = async (): Promise<UserConfig> =>
  (await loadConfigFromFile(
    { command: "build", mode: "production" },
    path.join(uiRoot, "vite.config.ts"),
  ))!.config;

const buildSsr = async (ssr: boolean) =>
  build(
    ssrConfig(await uiConfig(), {
      uiRoot,
      outDir: path.join(outDir, ssr ? "server" : "client"),
      ssr,
    }),
  );

await buildSsr(false);
await buildSsr(true);

const { base = "/" } = await uiConfig();
await writeFile(
  path.join(outDir, "ssr.json"),
  JSON.stringify({ base, outlet: SSR_OUTLET }, null, 2),
);
`;

const SSR_FILES = {
  "client.ts": client_ts,
  "render.tsx": render_tsx,
  "vite.ts": vite_ts,
  "build.ts": build_ts,
};

const gen_ssr_lib = async ({ LibDir }: AppData) => {
  const dir = join(LibDir, "lib/typescript/ssr");
  return Promise.all(
    Object.entries(SSR_FILES).map(([filename, content]) =>
      generateFile({ dir, filename, content }, "gen_ssr_lib"),
    ),
  );
};

export { gen_ssr_lib };
