/**
 * Name conversions: singular/plural snake, camel and caps names from a singular snake name, and clean snake names.
 *
 * shortName fits a name to a length limit. camelize works as Elixir's Macro.camelize (order_items to OrderItems), and camelToSnake gives a
 * module's file name (OrderItems to order_items).
 *
 * @module utils/string
 * @example
 * ```ts
 * import { getNamesFromSingularSnakeCase } from "@/utils/string";
 * const names = getNamesFromSingularSnakeCase("blog_post");
 * ```
 */
import { createHash } from "crypto";
import pluralize from "pluralize";

interface Names {
  pluralLowerCamel: string;
  pluralUpperCamel: string;
  singleLowerCamel: string;
  singleUpperCamel: string;
  singleCAPS: string;
  singleSnake: string;
  pluralSnake: string;
  singleChar?: string;
}

const getNamesFromSingularSnakeCase = (singularSnakeStr: string): Names | null => {
  if (!singularSnakeStr) return null;
  const pluralSnake = pluralizeSnakeCase(singularSnakeStr),
    singleUpperCamel = toUpperCamel(singularSnakeStr),
    singleLowerCamel = toLowerCamel(singleUpperCamel),
    pluralUpperCamel = toUpperCamel(pluralSnake),
    pluralLowerCamel = toLowerCamel(pluralUpperCamel),
    singleChar = singularSnakeStr[0],
    singleCAPS = toCAPS(singularSnakeStr);

  return {
    singleSnake: singularSnakeStr,
    pluralSnake,
    singleLowerCamel,
    singleUpperCamel,
    singleCAPS,
    pluralLowerCamel,
    pluralUpperCamel,
    singleChar,
  };
};

const pluralizeSnakeCase = (str: string): string => {
  const parts = str.split("_"),
    lastPartPlural = pluralize(parts.pop() || "");
  return [...parts, lastPartPlural].join("_");
};

const toUpperCamel = (snakeStr: string): string =>
  snakeStr
    .split("_")
    .map((word: string) => word.charAt(0).toUpperCase() + word.slice(1))
    .join("");

const toLowerCamel = (upperCamel: string): string =>
  upperCamel.replace(upperCamel[0], upperCamel[0].toLowerCase());

/** A snake name in capitals as typed, not singularized: auth_db -> AUTH_DB, orders -> ORDERS */
const toCAPS = (snakeStr: string): string => snakeStr.toUpperCase();

const camelize = (snake: string): string =>
  snake.replace(/(^|_)([a-z0-9])/g, (_, __, c) => c.toUpperCase());

const camelToSnake = (camelName: string): string =>
  camelName
    .replace(/([a-z0-9]|(?=[A-Z]))([A-Z])/g, "$1_$2")
    .replace(/^_/, "")
    .toLowerCase();

/** A user-typed name as snake case: lower case, spaces and dashes to _, anything else dropped */
const toCleanSnake = (raw: string): string =>
  raw
    .toLowerCase()
    .replace(/[\s-]/g, "_")
    .replace(/[^a-z0-9_]/g, "");

/** A name cut to the length a cloud takes, ending in a hash of the whole so no two are the same */
const shortName = (full: string, max: number): string => {
  const hash = createHash("sha256").update(full).digest("hex").slice(0, 6);
  return full.length <= max ? full : `${full.slice(0, max - 7).replace(/-+$/, "")}-${hash}`;
};

export type { Names };
export {
  getNamesFromSingularSnakeCase,
  pluralizeSnakeCase,
  toUpperCamel,
  toLowerCamel,
  toCleanSnake,
  toCAPS,
  camelize,
  camelToSnake,
  shortName,
};
