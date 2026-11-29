import path from "path";
import { join } from "@/utils/path";
import { generateFile } from "@/generators/index";
import { AppData } from "@/readers/get_app_data";

// Vite plugin that serves stored .br assets compressed, in dev and in builds
const gen_vite_brotli = async ({ AppNameSnake, AppDir }: AppData, uiName: string = "ui") => {
  const filename = "vite_brotli.ts";
  const dir = join(path.join(AppDir, `${AppNameSnake}_${uiName}`), "");
  const content = `import { readFileSync } from "node:fs";
import { brotliDecompressSync, gzipSync } from "node:zlib";
import type { Plugin } from "vite";

// \`import url from "./file.ext.br?brotli"\` gives the URL of file.ext, sent brotli-compressed.
// Dev serves the stored bytes with Content-Encoding. A build writes file.ext with .br and .gz beside
// it, which Plug.Static picks by Accept-Encoding.
const QUERY = ".br?brotli";
const DEV_PREFIX = "@brotli/";
const filePath = (id: string) => id.slice(0, -"?brotli".length);
const baseName = (id: string) =>
  id.split(/[\\\\/]/).pop()!.slice(0, -QUERY.length);

export const brotliAssets = (): Plugin => {
  const files = new Map<string, string>(); // served name -> .br path on disk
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
      files.set(name, filePath(id));
      if (dev)
        return \`export default \${JSON.stringify(\`\${base}\${DEV_PREFIX}\${name}\`)}\`;
      const ref = this.emitFile({
        type: "asset",
        name,
        source: brotliDecompressSync(readFileSync(filePath(id))),
      });
      return \`export default import.meta.ROLLUP_FILE_URL_\${ref}\`;
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = req.url?.split(DEV_PREFIX)[1]?.split("?")[0] ?? "";
        const path = files.get(name);
        if (!path) return next();
        const bytes = readFileSync(path);
        const accepts = /\\bbr\\b/.test(
          String(req.headers["accept-encoding"] ?? ""),
        );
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
          out.names.map((n) => files.get(n)).find(Boolean);
        if (!path) return;
        const source = readFileSync(path);
        this.emitFile({
          type: "asset",
          fileName: \`\${out.fileName}.br\`,
          source,
        });
        this.emitFile({
          type: "asset",
          fileName: \`\${out.fileName}.gz\`,
          source: gzipSync(brotliDecompressSync(source)),
        });
      });
    },
  };
};
`;
  return generateFile({ filename, dir, content }, "gen_vite_brotli");
};

export { gen_vite_brotli };
