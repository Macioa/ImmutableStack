/**
 * Wraps generated code in IMMUTABLE marker comments so later tools can find each block.
 *
 * @module utils/mark
 * @example
 * mark({ str: "export const a = 1;", type: "REDUCER", entity: "Todo" }, CommentType.TS);
 */

enum CommentType {
  EX = "EX",
  JS = "JS",
  TS = "TS",
}
type CommentDict = {
  [key in CommentType]: string;
};
const COMMENT_TYPES: CommentDict = {
  EX: "#",
  JS: "//",
  TS: "//",
};

/** Wraps str between two matching tagged comment lines */
const mark = (
  {
    str,
    type,
    entity = "",
  }: {
    str: string;
    type: string;
    entity?: string;
  },
  lang = CommentType.TS,
) => {
  const id = crypto.randomUUID(),
    tag = `${COMMENT_TYPES[lang]} ** IMMUTABLE ${entity} ${type} ${id} **`;
  return ["", tag, str, tag, ""].join("\n");
};

export { CommentType, mark };
