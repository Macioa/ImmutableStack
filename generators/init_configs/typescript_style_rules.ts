/**
 * The TypeScript style every app and the shared lib/typescript follow, in step with
 * ImmutableStack's own .cursorrules; apps/.oxlintrc.json enforces it. Also the module docs
 * rule for TypeScript and Elixir, enforced by mix lint (oxlint and credo).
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

const MODULE_DOCS_RULES = `## Module docs (TypeScript and Elixir)
- TypeScript: every module starts with a TypeDoc header, a \`/** ... */\` block (after a shebang, if any) with its purpose in plain words, \`@module <path without extension>\` and an \`@example\` showing how it is called, used or mounted.
- Elixir: every module has a \`@moduledoc\` with a purpose sentence and an \`## Examples\` section (plain indented code; \`iex>\` lines only where a test runs \`doctest\`). Keep phx.new's moduledocs and add the examples. No \`@moduledoc false\`.
- Exempt: tests (\`*.test.ts\`, \`*.spec.ts\`, \`test/\`), \`*.d.ts\`, config files (\`*.config.*\`, \`config/\`), barrel files that only re-export, mix.exs and migrations.
- \`mix lint\` enforces both: oxlint (\`immutable/module-doc\`) and credo (.credo.exs, credo/checks).
- \`mix docs\` builds both into doc/ (gitignored): ExDoc at doc/index.html, TypeDoc at doc/typescript.`;

export { TYPESCRIPT_STYLE_RULES, MODULE_DOCS_RULES };
