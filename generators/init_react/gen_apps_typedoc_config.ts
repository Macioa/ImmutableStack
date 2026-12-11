/**
 * Writes the TypeDoc setup that `mix docs` runs in apps/ after ExDoc:
 * - apps/typedoc.json: every JS app's src and each app's lib/typescript, into doc/typescript
 * - apps/tsconfig.typedoc.json: the program TypeDoc reads those files with
 * - apps/.pnpmfile.cjs: gives TypeDoc its own TypeScript 6, since TypeScript 7 ships no compiler API
 * - apps/typedoc_local_types.mjs: badges the types a module uses but does not export "Not Exported"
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

const LOCAL_TYPES_PLUGIN_FILE = "typedoc_local_types.mjs";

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
  /**
   * Types a module uses but does not export (component props) get documented on its page, so they link
   * ...and the local plugin badges those types "Not Exported", naming the module they are local to
   */
  plugin: ["typedoc-plugin-missing-exports", `./${LOCAL_TYPES_PLUGIN_FILE}`],
  placeInternalsInOwningModule: true,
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

const LOCAL_TYPES_PLUGIN = `/**
 * TypeDoc plugin: marks the types typedoc-plugin-missing-exports documents but their module does
 * not export (component props, local helpers) with a "Not Exported" badge and a line naming the
 * module they are local to, so their pages don't read as importable API.
 *
 * @module typedoc_local_types
 * @example
 * \`\`\`json
 * { "plugin": ["typedoc-plugin-missing-exports", "./${LOCAL_TYPES_PLUGIN_FILE}"] }
 * \`\`\`
 */
import { Comment, Converter, ReflectionKind } from "typedoc";

const TAG = "@notExported";

/** ts.SymbolFlags.Alias: an export that re-exports another symbol */
const ALIAS = 2097152;

/** Whether a module-level symbol is exported from the file that declares it, aliases resolved */
const isExported = (checker, symbol) => {
  const file = symbol?.declarations?.[0]?.getSourceFile(),
    exported = file?.symbol ? checker.getExportsOfModule(file.symbol) : [];
  return !file?.symbol || exported.some((sym) => (sym.flags & ALIAS ? checker.getAliasedSymbol(sym) : sym) === symbol);
};

const markLocal = (child, moduleName) => {
  const comment = child.comment ?? new Comment();
  comment.modifierTags.add(TAG);
  comment.summary = [
    ...comment.summary,
    { kind: "text", text: \`\${comment.summary.length ? "\\n\\n" : ""}Local to \` },
    { kind: "code", text: \`\\\`\${moduleName}\\\`\` },
    { kind: "text", text: ": not exported, so it can't be imported." },
  ];
  child.comment = comment;
};

/** Runs as each declaration is converted, while the TypeScript checker is still available */
const markIfLocal = (context, reflection) => {
  const { parent } = reflection,
    symbol = context.getSymbolFromReflection(reflection);
  if (!parent?.kindOf(ReflectionKind.Module) || isExported(context.checker, symbol)) return;
  markLocal(reflection, parent.getFullName());
};

export const load = (app) => {
  app.internationalization.addTranslations("en", { tag_notExported: "Not Exported" });
  app.on("bootstrapEnd", () =>
    app.options.setValue("modifierTags", [...new Set([...app.options.getValue("modifierTags"), TAG])]),
  );
  app.converter.on(Converter.EVENT_CREATE_DECLARATION, markIfLocal);
};
`;

const asJson = (config: object) => `${JSON.stringify(config, null, 2)}\n`;

const gen_apps_typedoc_config = async ({ AppDir }: AppData) => {
  const typedocFile = path.join(AppDir, "typedoc.json"),
    _logged = log({ level: 2, color: "BLUE" }, `\nGenerating apps/typedoc.json...`),
    _written = await Promise.all([
      writeFile(typedocFile, asJson(TYPEDOC_CONFIG)),
      writeFile(path.join(AppDir, "tsconfig.typedoc.json"), asJson(TYPEDOC_TSCONFIG)),
      writeFile(path.join(AppDir, ".pnpmfile.cjs"), PNPMFILE),
      writeFile(path.join(AppDir, LOCAL_TYPES_PLUGIN_FILE), LOCAL_TYPES_PLUGIN),
    ]);
  return { type: "file_created", path: typedocFile, content: "apps TypeDoc config" };
};

export { gen_apps_typedoc_config };
