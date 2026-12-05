// Custom oxlint rules for ImmutableStack (loaded through jsPlugins in .oxlintrc.json)

const PATTERNS = ["ObjectPattern", "ArrayPattern"];

// The pattern a nested pattern sits in, looking through defaults (`{ a: { b } = {} }`)
// and rest elements (`[...[a, b]]`)
const outerPattern = ({ parent }) => {
  const holder = ["AssignmentPattern", "RestElement"].includes(parent?.type)
    ? parent.parent
    : parent;
  const owner = holder?.type === "Property" ? holder.parent : holder;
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

export default {
  meta: { name: "immutable" },
  rules: { "no-nested-destructuring": noNestedDestructuring },
};
