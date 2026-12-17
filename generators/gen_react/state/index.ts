/**
 * Generates an entity's Redux store slice file from its genfile, combining the reducers and selectors it asks for, and its state tests.
 * An entity with requests also keeps its list's page details.
 *
 * @module generators/gen_react/state/index
 * @example
 * ```ts
 * import { gen_entity_store } from "@/generators/gen_react/state";
 * await gen_entity_store(generator, typeDict);
 * ```
 */
import { join } from "@/utils/path";
import { GenTypes, ImmutableGenerator } from "@/commands/immutable_gen";
import { mark } from "@/utils/mark";
import { log } from "@/utils/logger";
import { loremFunctions } from "@/utils/lorem";
import { generateFile } from "@/generators/gen_react";
import { get_reducer_exports, get_reducers } from "./reducers";
import { get_selector_exports, get_selectors } from "./selectors";
import { generate_entity_state_tests } from "./test";
import { pages } from "./unlisted";

const gen_entity_store = async (generator: ImmutableGenerator, typeDict: GenTypes) => {
  log({ level: 7 }, "GEN ENTITY STORE", generator);
  log({ level: 7 }, "TYPE DICT", typeDict);
  const { name, generate, AppData } = generator,
    { singleUpperCamel, singleLowerCamel, pluralLowerCamel } = name,
    { tstype, appstate, factory, stateSlice } = generate,
    pageKey = pages(generate) ? `${pluralLowerCamel}Page` : null,
    { LibDir } = AppData,
    sliceName = stateSlice?.name,
    filedir = join(LibDir as string, "lib/typescript/state/"),
    typeSource = (typeDict.TsType || typeDict.ImmutableGlobal)?.["ts"],
    stateSource = (typeDict.AppState || typeDict.ImmutableGlobal)?.["ts"],
    initialStateSource = typeDict.InitialAppState?.["ts"] || {},
    reducers = get_reducers(generator),
    reducerExports = get_reducer_exports(reducers),
    selectors = get_selectors(generator),
    selectorExports = get_selector_exports(selectors || []),
    typeKeys =
      "id: number;\n" +
      Object.keys(typeSource || {})
        .map((k) => `${k}: ${typeSource?.[k]}`)
        .join(";\n"),
    type = mark({
      str: `type ${tstype} = {${typeKeys}}`,
      type: "TYPEDEF",
      entity: singleUpperCamel,
    }),
    stateKeys = Object.keys(stateSource || {})
      .map((k) => `${k}: ${stateSource?.[k]}`)
      .concat(pageKey ? [`${pageKey}: PageMeta | null`] : [])
      .join(";\n"),
    state = mark({
      str: `interface ${appstate} {${stateKeys}}`,
      type: "APPSTATE",
      entity: singleUpperCamel,
    }),
    factoryFunKeys = Object.keys(typeSource || {})
      //@ts-ignore
      .map((k) => `${k}: ${loremFunctions(typeSource?.[k])}`)
      .join(",\n"),
    factoryFunInit = `const ${tstype}Factory = (params: object = {}): ${tstype} => {
    const ${singleUpperCamel} = {${factoryFunKeys}};
    return Object.assign(${singleUpperCamel}, params) as ${tstype};
}`,
    factoryFun = mark({
      str: factoryFunInit,
      type: "FACTORY",
      entity: singleUpperCamel,
    }),
    initialStateKeys = Object.keys(initialStateSource)
      .map((k) => `${k}: ${(initialStateSource as { [key: string]: any })[k]}`)
      .concat(pageKey ? [`${pageKey}: null`] : [])
      .join(",\n"),
    initialState = mark({
      str: `const initial${appstate}State: ${singleUpperCamel}StoreState = {${initialStateKeys}}`,
      type: "INITIAL_APPSTATE",
      entity: singleUpperCamel,
    }),
    Slice = `
const ${sliceName} = createSlice({
      name: "${singleUpperCamel}",
      initialState: initial${appstate}State,
      reducers: {
        ${get_reducers(generator)
          .map((rdcr) => mark({ str: rdcr, type: "REDUCER", entity: singleUpperCamel }))
          .join(",\n")}
      },
    });
const ${singleUpperCamel}Reducer = ${sliceName}.reducer;

${get_selectors(generator)
  ?.map((sel) => mark({ str: sel, type: "SELECTOR", entity: singleUpperCamel }))
  .join("\n")}
`,
    exportVars = [
      appstate ? `initial${appstate}State` : null,
      factory ? `${tstype}Factory` : null,
      sliceName ? `${singleUpperCamel}Reducer` : null,
      ...selectorExports,
    ]
      .filter((v) => !!v)
      .join(", "),
    exports = [
      sliceName
        ? `const { ${reducerExports.join(
            ", ",
          )} } = ${sliceName}.actions\nexport { ${reducerExports.join(", ")} }`
        : null,
      tstype || appstate
        ? `export type { ${[tstype, appstate, "GenericAppState"].join(", ")} }`
        : null,
      `export { ${exportVars} }`,
      sliceName ? `export default ${sliceName}` : null,
    ]
      .filter((v) => !!v)
      .join("\n"),
    genericAppStateInit = `interface GenericAppState {
    ${singleUpperCamel}Store: ${singleUpperCamel}StoreState;
    [key: string]: any;
}`,
    genericAppState = mark({
      str: genericAppStateInit,
      type: "GENERIC_APPSTATE",
      entity: singleUpperCamel,
    }),
    content = `/**
 * Redux slice for ${singleUpperCamel}: its type, store state, factory, reducers and selectors.
 *
 * @module state/${singleUpperCamel}
 * @example
 * \`\`\`ts
 * import { set${singleUpperCamel}, select${singleUpperCamel} } from "./state/${singleUpperCamel}";
 * dispatch(set${singleUpperCamel}(${singleUpperCamel}Factory()));
 * \`\`\`
 */
import { createSlice } from "@reduxjs/toolkit";
import type { PayloadAction } from "@reduxjs/toolkit";
${pageKey ? `import type { PageMeta } from "../requests";` : ""}
${factory ? `import Lorem from "../utils/lorem";` : ""}
${generate.liveRequests ? `import { reconcile, upsertAllAt, withoutIds } from "../utils/list";` : ""}
${tstype ? `import type { EntityReadProps, EntityWriteProps } from "../utils/props";` : ""}

${tstype ? `\n${type}\n` : ""}
${appstate ? `\n${state}\n` : ""}
${appstate ? `\n${initialState}\n` : ""}
${factory ? `\n${factoryFun}\n` : ""}
${sliceName ? `\n${Slice}\n` : ""}

${genericAppState}

${
  tstype
    ? `export type ${singleUpperCamel}ReadProps = EntityReadProps<${tstype}, "${singleLowerCamel}", "${pluralLowerCamel}">;
export type ${singleUpperCamel}WriteProps = EntityWriteProps<${tstype}>;`
    : ""
}

${exports}
`;

  return Promise.all([
    generateFile(
      { dir: filedir, filename: `${singleUpperCamel}.tsx`, content },
      "gen_entity_store",
    ),
    generate_entity_state_tests(generator, reducers, selectors || []),
  ]);
};

export { gen_entity_store, generate_entity_state_tests };
