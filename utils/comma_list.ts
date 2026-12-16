/**
 * Splits a comma-separated list, as typed in a flag or written in an Elixir list.
 *
 * @module utils/comma_list
 * @example
 * ```ts
 * import { commaList } from "@/utils/comma_list";
 * commaList("claude, cursor,"); // ["claude", "cursor"]
 * ```
 */

/** The trimmed items, without blanks */
const commaList = (text: string = "") =>
  text
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

export { commaList };
