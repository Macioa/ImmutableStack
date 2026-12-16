/**
 * Lorem ipsum value expressions for generated test data, by type.
 *
 * @module utils/lorem
 * @example
 * ```ts
 * import { loremFunctions } from "@/utils/lorem";
 * const expression = loremFunctions("string");
 * ```
 */
import { LoremIpsum } from "lorem-ipsum";

const lorem = new LoremIpsum();

const dict = {
  number: "Math.floor(Math.random() * 100)",
  string: "Lorem.generateWords(3)",
  boolean: "Math.random() > 0.5",
  object: "({ lorem: Lorem.generateWords(1), ipsum: Lorem.generateWords(2) })",
  array: 'Lorem.generateWords(3).split(" ")',
  any: "Lorem.generateSentences(1)",
};

const funDict = {
  number: () => Math.floor(Math.random() * 100),
  string: () => lorem.generateWords(3),
  boolean: () => Math.random() > 0.5,
  object: () => ({
    lorem: lorem.generateWords(1),
    ipsum: lorem.generateWords(2),
  }),
  array: () => lorem.generateWords(3).split(" "),
  any: () => lorem.generateSentences(1),
};

const loremConvert = (data: { [key: string]: keyof typeof funDict }) => {
  const res: { [key: string]: any } = {};
  Object.keys(data).forEach((key) => {
    res[key] = funDict[data[key]]();
  });
  return res;
};

type DictKey = keyof typeof dict;

/** A list type (number[]) gets a list of its inner sample; an unknown type gets a sentence */
const loremFunctions = (type: string): string =>
  type.endsWith("[]")
    ? `[${loremFunctions(type.slice(0, -2))}]`
    : dict[type as DictKey] || dict.any;

export { loremFunctions, loremConvert };
