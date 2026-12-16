/**
 * Gives an Elixir module a `@moduledoc` with a purpose and an `## Examples` section, for modules
 * written by tools such as phx.new. A heredoc moduledoc keeps its text and gains the examples; a
 * one-line or `false` moduledoc becomes a heredoc; a module without one gets it after its
 * `defmodule` line. A moduledoc that already has `## Examples` is left alone.
 *
 * @module utils/moduledoc
 * @example
 * ```ts
 * import { withModuledoc } from "@/utils/moduledoc";
 * const content = withModuledoc(source, "MyAppWeb.Router", {
 *   purpose: "Routes requests to the web app's controllers.",
 *   examples: `get "/nodes", StatusController, :index`,
 * });
 * ```
 */

type ModuleDoc = { purpose: string; examples: string };

const EXISTING = /^([ \t]*)@moduledoc (false|"""\n[\s\S]*?\n[ \t]*"""|"[^"\n]*")\n/m;

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const indentLines = (text: string, indent: string) =>
  text
    .split("\n")
    .map((line) => (line.trim() ? `${indent}${line}` : ""))
    .join("\n");

const examplesSection = (examples: string, indent: string) =>
  `${indent}## Examples\n\n${indentLines(examples, `${indent}    `)}\n`;

const heredoc = (purpose: string, examples: string, indent: string) =>
  `${indent}@moduledoc """\n${indentLines(purpose, indent)}\n\n${examplesSection(examples, indent)}${indent}"""\n`;

/**
 * The module's own head: from its defmodule line to its first function or nested module at the
 * module's own indentation (deeper ones sit in a doc's examples)
 */
const headOf = (body: string, indent: string) => {
  const end = body.search(
    new RegExp(`\\n${indent}(def|defp|defmacro|defmodule|defstruct|schema|embedded_schema)\\b`),
  );
  return end < 0 ? body : body.slice(0, end + 1);
};

const withExamples = (existing: string, examples: string, indent: string) =>
  existing.replace(
    /\n([ \t]*)"""\n$/,
    (_match, closing: string) => `\n\n${examplesSection(examples, indent)}${closing}"""\n`,
  );

const replaced = (doc: string, { purpose, examples }: ModuleDoc, indent: string) => {
  const oneLine = doc.match(/^"([^"\n]*)"$/);
  if (doc === "false") return heredoc(purpose, examples, indent);
  if (oneLine) return heredoc(oneLine[1], examples, indent);
  return withExamples(`${indent}@moduledoc ${doc}\n`, examples, indent);
};

const withModuledoc = (content: string, module: string, doc: ModuleDoc) => {
  const header = new RegExp(`^([ \\t]*)defmodule ${escapeRegex(module)} do\\n`, "m"),
    found = content.match(header),
    start = found ? (found.index as number) + found[0].length : -1,
    indent = found ? `${found[1]}  ` : "",
    head = found ? headOf(content.slice(start), indent) : "",
    existing = head.match(EXISTING);
  if (!found || /## Examples/.test(existing?.[0] ?? "")) return content;
  if (!existing)
    return `${content.slice(0, start)}${heredoc(doc.purpose, doc.examples, indent)}${content.slice(start)}`;
  return content.replace(existing[0], () => replaced(existing[2], doc, existing[1]));
};

export { withModuledoc };
export type { ModuleDoc };
