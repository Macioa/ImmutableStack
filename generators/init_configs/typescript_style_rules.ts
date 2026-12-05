/**
 * The TypeScript style every app and the shared lib/typescript follow, in step with
 * ImmutableStack's own .cursorrules; apps/.oxlintrc.json enforces it.
 *
 * @module generators/init_configs/typescript_style_rules
 * @example
 * ```ts
 * import { TYPESCRIPT_STYLE_RULES } from "@/generators/init_configs/typescript_style_rules";
 * const content = `# Rules\n${TYPESCRIPT_STYLE_RULES}`;
 * ```
 */
const TYPESCRIPT_STYLE_RULES = `## TypeScript Style (every app and apps/<app>/lib/typescript)
One set of rules for all TypeScript: apps/.oxfmtrc.json (format) and apps/.oxlintrc.json (lint).
No app keeps rules of its own. Run \`mix format\` and \`mix lint\` from the umbrella root.

### Architecture
- Use simple single-responsibility functions in correlating modules.
- Use an options object as the last arg, with defaults: \`fn(data, { name = "ui" } = {})\`.

### Functional programming
- Avoid classes, references and in-memory state outside of single functions.
- Use const. One \`const\` per function or block body, at the top, its declarations
  comma-separated (\`const a = 1, b = 2;\`), then the statements. Module-level consts keep one
  statement each.
- Unused names follow Elixir conventions: \`_\` or a \`_\` prefix. Keep the name instead of deleting it.
- An \`await\` that isn't strictly needed is fine: it declares intent.
- Name things so the name carries the why; avoid comments inside function bodies.

### Control flow
- Prefer switch statements and destructuring.
- Destructure one layer at a time: \`const { a } = thing; const { b } = a;\`.
- Keep nesting to two layers: blocks, nested callbacks, and no nested ternaries.
- Prefer array functions over for loops; avoid while loops.
- Prefer short one or two line if statements.`;

export { TYPESCRIPT_STYLE_RULES };
