/**
 * Custom oxlint rules for ImmutableStack, loaded through jsPlugins in .oxlintrc.json: no-nested-destructuring, one-const-per-block and module-doc.
 *
 * @module lint/immutable_rules
 * @example
 * ```json
 * { "jsPlugins": ["./lint/immutable_rules.mjs"], "rules": { "immutable/module-doc": "warn" } }
 * ```
 */

const PATTERNS = ["ObjectPattern", "ArrayPattern"];

/**
 * The pattern a nested pattern sits in, looking through defaults (`{ a: { b } = {} }`)
 * and rest elements (`[...[a, b]]`)
 */
const outerPattern = ({ parent }) => {
  const holder = ["AssignmentPattern", "RestElement"].includes(parent?.type)
      ? parent.parent
      : parent,
    owner = holder?.type === "Property" ? holder.parent : holder;
  return PATTERNS.includes(owner?.type) ? owner : null;
};

/**
 * One layer of destructuring per statement:
 *   const { a: { b } } = thing   ->   const { a } = thing; const { b } = a;
 */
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

/**
 * One `const` per function or block body: `const a = 1, b = 2;`. Module-level consts
 * (top-level helpers) keep a statement each.
 */
const oneConstPerBlock = {
  meta: {
    type: "suggestion",
    docs: { description: "Group a block's consts into one declaration" },
    messages: {
      extra: "Group this into the block's first const: `const a = 1, b = 2;`.",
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

/** Exempt from module-doc: tests, declarations and config files */
const EXEMPT = [/\.(test|spec)\.[cm]?[jt]sx?$/, /(^|[\\/])test[\\/]/, /\.d\.ts$/, /\.config\./];

/** A barrel only imports and re-exports */
const isBarrel = ({ body }) =>
  body.length > 0 &&
  body.every(
    (s) =>
      ["ImportDeclaration", "ExportAllDeclaration"].includes(s.type) ||
      (s.type === "ExportNamedDeclaration" && !s.declaration),
  );

/** The first block of a file, after any shebang: a TypeDoc comment or null */
const leadingDoc = (text) => {
  const rest = text.replace(/^﻿?(#![^\n]*\n)?\s*/, "");
  return rest.startsWith("/**") ? rest.slice(0, rest.indexOf("*/") + 2) : null;
};

/** The doc's text without its tags: the purpose sentence */
const purpose = (doc) =>
  doc
    .replace(/^\/\*\*|\*\/$/g, "")
    .split(/\n\s*\*?\s?@/)[0]
    .replace(/^\s*\*/gm, "")
    .trim();

/** What a header lacks, by name */
const missingParts = (doc) =>
  [
    [/@module\b/.test(doc), "`@module`"],
    [purpose(doc).length > 0, "a purpose sentence"],
    [/@example\b/.test(doc), "an `@example`"],
  ]
    .filter(([ok]) => !ok)
    .map(([_, name]) => name);

/** Every module starts with a TypeDoc header: `@module`, a purpose and an `@example` */
const moduleDoc = {
  meta: {
    type: "suggestion",
    docs: { description: "Start every module with a TypeDoc header" },
    messages: {
      missing:
        "Start the module with a `/** ... */` TypeDoc header: `@module`, its purpose and an `@example`.",
      incomplete: "The module's TypeDoc header needs {{missing}}.",
    },
  },
  create: (context) => ({
    Program: (node) => {
      const filename = context.filename ?? context.getFilename(),
        doc = leadingDoc(context.sourceCode.text),
        missing = doc ? missingParts(doc) : [],
        loc = { line: 1, column: 0 };
      if (EXEMPT.some((re) => re.test(filename)) || isBarrel(node)) return;
      if (!doc) return context.report({ node, loc, messageId: "missing" });
      missing.length &&
        context.report({
          node,
          loc,
          messageId: "incomplete",
          data: { missing: missing.join(", ") },
        });
    },
  }),
};

export default {
  meta: { name: "immutable" },
  rules: {
    "no-nested-destructuring": noNestedDestructuring,
    "one-const-per-block": oneConstPerBlock,
    "module-doc": moduleDoc,
  },
};
