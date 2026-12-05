/**
 * Writes the TypeDoc setup that `mix docs` runs in apps/ after ExDoc:
 * - apps/typedoc.json: every JS app's src and each app's lib/typescript, into doc/typescript
 * - apps/tsconfig.typedoc.json: the program TypeDoc reads those files with
 * - apps/.pnpmfile.cjs: gives TypeDoc its own TypeScript 6, since TypeScript 7 ships no compiler API
 *
 * @module generators/init_react/gen_apps_typedoc_config
 * @example
 * ```ts
 * import { gen_apps_typedoc_config } from "@/generators/init_react/gen_apps_typedoc_config";
 * await gen_apps_typedoc_config(appData);
 * ```
 */
import path from "path";
import { writeFile } from "fs/promises";
import { AppData } from "../../readers/get_app_data";
import { log } from "../../utils/logger";

const TYPEDOC_TYPESCRIPT = "6.0.3";

const SOURCES = ["*/src", "*/lib/typescript"];

const TYPEDOC_CONFIG = {
  $schema: "https://typedoc.org/schema.json",
  name: "TypeScript",
  entryPointStrategy: "expand",
  entryPoints: SOURCES,
  exclude: [
    "**/*.test.ts",
    "**/*.test.tsx",
    "**/*.spec.ts",
    "**/*.spec.tsx",
    "**/test/**",
    "**/node_modules/**",
    "**/dist/**",
    "**/*.d.ts",
  ],
  tsconfig: "tsconfig.typedoc.json",
  out: "../doc/typescript",
  skipErrorChecking: true,
  excludeExternals: true,
  validation: { notExported: false },
  treatWarningsAsErrors: false,
};

const TYPEDOC_TSCONFIG = {
  compilerOptions: {
    target: "ES2022",
    module: "ESNext",
    moduleResolution: "bundler",
    jsx: "react-jsx",
    lib: ["ES2022", "DOM", "DOM.Iterable"],
    types: [],
    skipLibCheck: true,
    noEmit: true,
  },
  include: SOURCES,
  exclude: ["**/node_modules", "**/dist", "**/build"],
};

const PNPMFILE = `/**
 * pnpm install hooks. TypeDoc reads TypeScript through its compiler API, which TypeScript 7 no
 * longer ships, so TypeDoc gets its own TypeScript ${TYPEDOC_TYPESCRIPT} instead of the apps' TypeScript 7.
 *
 * @module pnpmfile
 * @example
 * \`\`\`sh
 * pnpm install          # applies the hook
 * pnpm exec typedoc     # TypeDoc runs on TypeScript ${TYPEDOC_TYPESCRIPT}
 * \`\`\`
 */

const TYPEDOC_TYPESCRIPT = "${TYPEDOC_TYPESCRIPT}";

const readPackage = (pkg) =>
  pkg.name === "typedoc"
    ? {
        ...pkg,
        peerDependencies: {},
        dependencies: { ...pkg.dependencies, typescript: TYPEDOC_TYPESCRIPT },
      }
    : pkg;

module.exports = { hooks: { readPackage } };
`;

const asJson = (config: object) => `${JSON.stringify(config, null, 2)}\n`;

const gen_apps_typedoc_config = async ({ AppDir }: AppData) => {
  const typedocFile = path.join(AppDir, "typedoc.json"),
    _logged = log({ level: 2, color: "BLUE" }, `\nGenerating apps/typedoc.json...`),
    _written = await Promise.all([
      writeFile(typedocFile, asJson(TYPEDOC_CONFIG)),
      writeFile(path.join(AppDir, "tsconfig.typedoc.json"), asJson(TYPEDOC_TSCONFIG)),
      writeFile(path.join(AppDir, ".pnpmfile.cjs"), PNPMFILE),
    ]);
  return { type: "file_created", path: typedocFile, content: "apps TypeDoc config" };
};

export { gen_apps_typedoc_config };
