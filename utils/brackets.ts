/**
 * Finds the bracket closing a list, so lists holding lists are read and edited whole.
 *
 * @module utils/brackets
 * @example
 * ```ts
 * import { closingBracket } from "@/utils/brackets";
 * const end = closingBracket("[db: []]", 0); // 7
 * ```
 */

const DEPTH: Record<string, number> = { "[": 1, "]": -1 };

/** Index of the ] closing the [ at open, or -1 when it is never closed */
const closingBracket = (text: string, open: number) => {
  const closed = Array.from(text.slice(open).matchAll(/[[\]]/g)).reduce(
    (state, { 0: char, index }) => {
      const depth = state.depth + DEPTH[char];
      return { depth, end: state.end < 0 && depth === 0 ? open + index : state.end };
    },
    { depth: 0, end: -1 },
  );
  return closed.end;
};

export { closingBracket };
