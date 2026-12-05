/**
 * Writes the TypeScript rules shared by every app and lib/typescript under apps/:
 * - apps/.oxfmtrc.json: formatting (Prettier 3 style, width 100)
 * - apps/.oxlintrc.json and apps/lint/immutable_rules.mjs: lint rules, the same as ImmutableStack's own
 * No app keeps rules of its own.
 *
 * @module generators/init_react/gen_apps_oxfmt_config
 * @example
 * ```ts
 * import { gen_apps_oxfmt_config } from "@/generators/init_react/gen_apps_oxfmt_config";
 * gen_apps_oxfmt_config(appData);
 * ```
 */
import path from "path";
import { mkdir, writeFile } from "fs/promises";
import { AppData } from "../../readers/get_app_data";
import { log } from "../../utils/logger";

const OXFMT_CONFIG = {
  printWidth: 100,
  tabWidth: 2,
  useTabs: false,
  semi: true,
  singleQuote: false,
  jsxSingleQuote: false,
  trailingComma: "all",
  bracketSpacing: true,
  arrowParens: "always",
  endOfLine: "lf",
  ignorePatterns: ["**/node_modules/**", "**/dist/**", "**/build/**"],
};

const OXLINT_CONFIG = {
  rules: {
    "no-unused-vars": [
      "warn",
      {
        argsIgnorePattern: "^_",
        varsIgnorePattern: "^_",
        caughtErrorsIgnorePattern: "^_",
        destructuredArrayIgnorePattern: "^_",
        ignoreRestSiblings: true,
      },
    ],
    "no-useless-escape": "off",
    "no-regex-spaces": "off",
    "no-useless-backreference": "off",
    "unicorn/no-await-in-promise-methods": "off",
    "no-extra-boolean-cast": "off",
    "no-unused-expressions": ["warn", { allowShortCircuit: true, allowTernary: true }],
    "unicorn/no-useless-spread": "off",
    "unicorn/no-useless-fallback-in-spread": "off",
    "max-depth": ["warn", { max: 2 }],
    "max-nested-callbacks": ["warn", { max: 2 }],
    "no-nested-ternary": "warn",
    "immutable/no-nested-destructuring": "warn",
    "immutable/one-const-per-block": "warn",
  },
  jsPlugins: ["./lint/immutable_rules.mjs"],
  ignorePatterns: ["**/node_modules/**", "**/dist/**", "**/build/**"],
};

// Kept in step with ImmutableStack's own lint/immutable_rules.mjs
const IMMUTABLE_RULES = `// Custom oxlint rules (loaded through jsPlugins in apps/.oxlintrc.json)

const PATTERNS = ["ObjectPattern", "ArrayPattern"];

// The pattern a nested pattern sits in, looking through defaults (\`{ a: { b } = {} }\`)
// and rest elements (\`[...[a, b]]\`)
const outerPattern = ({ parent }) => {
  const holder = ["AssignmentPattern", "RestElement"].includes(parent?.type)
      ? parent.parent
      : parent,
    owner = holder?.type === "Property" ? holder.parent : holder;
  return PATTERNS.includes(owner?.type) ? owner : null;
};

// One layer of destructuring per statement:
//   const { a: { b } } = thing   ->   const { a } = thing; const { b } = a;
const noNestedDestructuring = {
  meta: {
    type: "suggestion",
    docs: { description: "Destructure one layer at a time" },
    messages: {
      nested: "Destructure one layer at a time: pull this out into its own destructure.",
    },
  },
  create: (context) => {
    const check = (node) => outerPattern(node) && context.report({ node, messageId: "nested" });
    return { ObjectPattern: check, ArrayPattern: check };
  },
};

// One \`const\` per function or block body: \`const a = 1, b = 2;\`. Module-level consts
// (top-level helpers) keep a statement each.
const oneConstPerBlock = {
  meta: {
    type: "suggestion",
    docs: { description: "Group a block's consts into one declaration" },
    messages: {
      extra: "Group this into the block's first const: \`const a = 1, b = 2;\`.",
    },
  },
  create: (context) => ({
    BlockStatement: ({ body }) =>
      body
        .filter((s) => s.type === "VariableDeclaration" && s.kind === "const")
        .slice(1)
        .forEach((node) => context.report({ node, messageId: "extra" })),
  }),
};

export default {
  meta: { name: "immutable" },
  rules: {
    "no-nested-destructuring": noNestedDestructuring,
    "one-const-per-block": oneConstPerBlock,
  },
};
`;

const asJson = (config: object) => `${JSON.stringify(config, null, 2)}\n`;

const gen_apps_oxfmt_config = async ({ AppDir }: AppData) => {
  const oxfmtFile = path.join(AppDir, ".oxfmtrc.json"),
    oxlintFile = path.join(AppDir, ".oxlintrc.json"),
    rulesDir = path.join(AppDir, "lint"),
    rulesFile = path.join(rulesDir, "immutable_rules.mjs"),
    _logged = log(
      { level: 2, color: "BLUE" },
      `\nGenerating apps/.oxfmtrc.json and apps/.oxlintrc.json...`,
    ),
    _rulesDir = await mkdir(rulesDir, { recursive: true }),
    _written = await Promise.all([
      writeFile(oxfmtFile, asJson(OXFMT_CONFIG)),
      writeFile(oxlintFile, asJson(OXLINT_CONFIG)),
      writeFile(rulesFile, IMMUTABLE_RULES),
    ]);
  return {
    type: "file_created",
    path: oxfmtFile,
    content: "apps TypeScript format and lint rules",
  };
};

export { gen_apps_oxfmt_config };
