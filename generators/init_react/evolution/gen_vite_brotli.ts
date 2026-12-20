/**
 * Writes the Vite plugin that serves ?brotli imports as brotli compressed assets: one copy in apps/ (.mts: apps/package.json is CommonJS),
 * shared by every UI. Kept when it is already there.
 *
 * @module generators/init_react/evolution/gen_vite_brotli
 * @example
 * ```ts
 * import { gen_vite_brotli } from "@/generators/init_react/evolution/gen_vite_brotli";
 * gen_vite_brotli(appData, "ui");
 * ```
 */
import { generateFileOnce } from "@/generators/index";
import { AppData } from "@/readers/get_app_data";

/** Vite plugin that serves stored .br assets compressed, in dev and in builds */
const gen_vite_brotli = async ({ AppDir }: AppData, _uiName: string = "ui") => {
  const filename = "vite_brotli.mts",
    dir = AppDir,
    content = `/**
 * Vite plugin for ?brotli imports, shared by every UI: serves the file in dev and emits a brotli-compressed asset in
 * builds, so large assets ship small.
 *
 * @module vite_brotli
 * @example
 * \`\`\`ts
 * import { brotliAssets } from "../vite_brotli.mts";
 * export default defineConfig({ plugins: [brotliAssets()] });
 * \`\`\`
 */
import { readFileSync } from "node:fs";
import { brotliDecompressSync } from "node:zlib";
import type { Plugin } from "vite";

/**
 * \`import url from "./file.ext.br?brotli"\` gives the URL of file.ext, sent brotli-compressed.
 * Dev serves the stored bytes with Content-Encoding. A build writes file.ext with .br beside
 * it, which Plug.Static picks by Accept-Encoding.
 */
const QUERY = ".br?brotli";
const DEV_PREFIX = "@brotli/";
const filePath = (id: string) => id.slice(0, -"?brotli".length);
const baseName = (id: string) =>
  id.split(/[\\\\/]/).pop()!.slice(0, -QUERY.length);

export const brotliAssets = (): Plugin => {
  const brPathByServedName = new Map<string, string>();
  let base = "/";
  let dev = false;
  return {
    name: "immutable-brotli-assets",
    enforce: "pre",
    configResolved: (config) => {
      base = config.base;
      dev = config.command === "serve";
    },
    load(id) {
      if (!id.endsWith(QUERY)) return null;
      const name = baseName(id);
      brPathByServedName.set(name, filePath(id));
      if (dev)
        return \`export default \${JSON.stringify(\`\${base}\${DEV_PREFIX}\${name}\`)}\`;
      return \`export default import.meta.ROLLUP_FILE_URL_\${this.emitFile({
        type: "asset",
        name,
        source: brotliDecompressSync(readFileSync(filePath(id))),
      })}\`;
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = req.url?.split(DEV_PREFIX)[1]?.split("?")[0] ?? "",
          path = brPathByServedName.get(name),
          bytes = path && readFileSync(path),
          accepts = /\\bbr\\b/.test(String(req.headers["accept-encoding"] ?? ""));
        if (!bytes) return next();
        if (accepts) res.setHeader("Content-Encoding", "br");
        res.setHeader("Vary", "Accept-Encoding");
        res.setHeader("Content-Type", "application/octet-stream");
        res.end(accepts ? bytes : brotliDecompressSync(bytes));
      });
    },
    generateBundle(_options, bundle) {
      Object.values(bundle).forEach((out) => {
        const path =
          out.type === "asset" &&
          out.names.map((n) => brPathByServedName.get(n)).find(Boolean);
        if (!path) return;
        this.emitFile({
          type: "asset",
          fileName: \`\${out.fileName}.br\`,
          source: readFileSync(path),
        });
      });
    },
  };
};
`;
  return generateFileOnce({ filename, dir, content }, "gen_vite_brotli");
};

export { gen_vite_brotli };
