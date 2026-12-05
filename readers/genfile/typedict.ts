/**
 * Parses the GenType interfaces and initial app state declared in a genfile into type dictionaries, and maps them to their equivalents.
 *
 * @module readers/genfile/typedict
 * @example
 * ```ts
 * import { readAllTypes } from "@/readers/genfile/typedict";
 * const genTypes = readAllTypes(fileContent, dict);
 * ```
 */
import { Dict, TypeDict, GenTypes, GenTypesKey } from "@/commands/immutable_gen";
import { log } from "@/utils/logger";

const readAllTypes = (fileContent: string, dict: Dict): GenTypes => ({
  ...getGenTypes(fileContent, dict),
  ...getInitialAppState(fileContent),
});

const getGenTypes = (fileContent: string, dict: Dict): GenTypes => {
  const interfaces: GenTypes = {};
  fileContent.replace(
    /(interface\s+)(\w+)(\s+extends\s+GenType\<\{\s+)([^\>]*?)(\s+\}\>\s*\{\})/g,
    (_m, _i, name, _d, definition) => {
      log({ level: 9 }, "Found Type: ", { name, definition });
      const { ex, ts }: TypeDict = interperetType(name, definition, dict),
        has_properties = !!Object.keys(ts).length || !!Object.keys(ex).length;
      if (has_properties) interfaces[name as GenTypesKey] = { name, ts, ex };
      return "";
    },
  );

  return interfaces;
};

const getInitialAppState = (fileContent: string): GenTypes => {
  const interfaces: GenTypes = {};
  fileContent.replace(
    /(interface\s+)(InitialAppState)(\s+extends\s+AppState\s*\{\s*)([^\>]*?)(\s*\}\s+\w+)/g,
    (_m, _i, _a, _d, definition) => {
      log({ level: 9 }, "Found InitalState: ", { definition });
      const { ex, ts }: TypeDict = interperetType("InitialAppState", definition),
        has_properties = !!Object.keys(ts).length || !!Object.keys(ex).length;
      if (has_properties) interfaces.InitialAppState = { name: "InitialAppState", ts, ex };
      return "";
    },
  );

  return interfaces;
};

const COMMENTS = /\/\/.*|\/\*[\s\S]*?\*\//g;
const TRAILING_SEPARATORS = /[;,]\s*(?=$)/gm;
const KEY_VALUE_LINE = /^\s*\"?(\w+)\"?\s*:\s*(.*?)\s*$/gm;

const interperetType = (name: string, definition: string, dict: Dict = {}): TypeDict => {
  const sanitized = definition.replace(COMMENTS, "").replace(TRAILING_SEPARATORS, "").trim(),
    definitionList = [...sanitized.matchAll(KEY_VALUE_LINE)].map(([_, key, value]) => ({
      key,
      value: value.trim(),
    })),
    type: TypeDict = definitionList.reduce(
      (acc, { key, value }) =>
        Object.assign(acc, {
          ex: { ...acc.ex, [key]: value },
          ts: { ...acc.ts, [key]: dict[value] || value },
        }),
      { name, ts: {}, ex: {} },
    );
  definitionList.forEach((pair) => log({ level: 8 }, pair));
  log({ level: 6 }, "Parsed Type: ", type);
  return type;
};

const getTypeEquivalents = (
  file: string,
  mem: { [key: string]: string } = {},
): { [key: string]: string } => {
  const type_reg = /type\s(\w+)\s=\s(\w+)\s&\s\{\s__brand\:/gs;
  file.replace(type_reg, (f: string, ex: string, ts: string) => {
    mem[ex] = ts;
    return "";
  });
  return mem;
};

export { getGenTypes, getTypeEquivalents, getInitialAppState, readAllTypes };
