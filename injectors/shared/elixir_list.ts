/**
 * Adds an entry to an Elixir list literal, once. The list is found by a regex with three groups
 * (opening, items, closing); an entry is skipped when the list already names it as a whole name,
 * so :my_app_bill is not taken for :my_app_billing. Logs when the list is missing instead of
 * skipping silently.
 *
 * @module injectors/shared/elixir_list
 * @example
 * ```ts
 * import { with_list_entry } from "@/injectors/shared/elixir_list";
 * const next = with_list_entry(file, /(\bapis: \[)([^\]]*)(\])/, ":my_app_web", ":my_app_web")(content);
 * ```
 */
import { log } from "@/utils/logger";

type Edit = (content: string) => string;

const warn_missing = (file: string, entry: string) =>
  log(
    { level: 1, color: "RED" },
    `\nCould not find where to add "${entry}" in ${file}: add it by hand.\n`,
  );

/** The list's text with the entry at its end, whether the formatter left a trailing comma or not */
const appended = (items: string, entry: string) =>
  [items.trim().replace(/,$/, ""), entry].filter(Boolean).join(", ");

const isListed = (items: string, name: string) =>
  new RegExp(`(?<![\\w.])${name.replace(/\./g, "\\.")}(?![\\w.])`).test(items);

const with_list_entry =
  (file: string, list: RegExp, name: string, entry: string): Edit =>
  (content) => {
    const found = content.match(list);
    if (!found) return (warn_missing(file, entry), content);
    return isListed(found[2], name)
      ? content
      : content.replace(
          list,
          (_, open, items, close) => `${open}${appended(items, entry)}${close}`,
        );
  };

/** Applies edits in order to a file's text */
const apply_edits = (edits: Edit[]) => (content: string) =>
  edits.reduce((text, edit) => edit(text), content);

export { apply_edits, with_list_entry };
export type { Edit };
