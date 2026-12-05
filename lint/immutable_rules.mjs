// Custom oxlint rules for ImmutableStack (loaded through jsPlugins in .oxlintrc.json)

const PATTERNS = ["ObjectPattern", "ArrayPattern"];

// The pattern a nested pattern sits in, looking through defaults (`{ a: { b } = {} }`)
// and rest elements (`[...[a, b]]`)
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

// One `const` per function or block body: `const a = 1, b = 2;`. Module-level consts
// (top-level helpers) keep a statement each.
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

export default {
  meta: { name: "immutable" },
  rules: {
    "no-nested-destructuring": noNestedDestructuring,
    "one-const-per-block": oneConstPerBlock,
  },
};
