/**
 * Builds the reducer headers, definitions, exports and tests for an entity's Redux slice from the reducers its genfile lists.
 *
 * @module generators/gen_react/state/reducers
 * @example
 * ```ts
 * import { get_reducers } from "@/generators/gen_react/state/reducers";
 * const reducers = get_reducers(generator);
 * ```
 */
import { ImmutableGenerator } from "@/commands/immutable_gen";
import { log } from "@/utils/logger";
import { StringOnlyMap } from "@/utils/map";

const setOne = ({ singleUpperCamel, singleLowerCamel, appstate }: StringOnlyMap) => ({
  header: `set${singleUpperCamel}(state: ${appstate}, action: PayloadAction<${singleUpperCamel}>`,
  definition: `set${singleUpperCamel}(state: ${appstate}, action: PayloadAction<${singleUpperCamel}>) {
          state.${singleLowerCamel} = action.payload;
        }`,
});

const setMany = ({
  pluralUpperCamel,
  singleUpperCamel,
  appstate,
  pluralLowerCamel,
}: StringOnlyMap) => ({
  header: `set${pluralUpperCamel}(state: ${appstate}, action: PayloadAction<${singleUpperCamel}[]>`,
  definition: `set${pluralUpperCamel}(state: ${appstate}, action: PayloadAction<${singleUpperCamel}[]>) {
          state.${pluralLowerCamel} = action.payload;
        }`,
});

const customReducer = (header: string) => {
  const [, payloadArg] = header.match(/,\s*(\w+)\s*:/) || [];
  return `${header} {
      // TODO: implement custom reducer ${payloadArg ? `\n      void ${payloadArg};` : ""}
      return state;
    }`;
};

const setOneTest = (
  { pluralUpperCamel, singleUpperCamel, singleLowerCamel, appstate }: StringOnlyMap,
  header = `set${pluralUpperCamel}(state: ${appstate}, action: PayloadAction<${singleUpperCamel}[]>`,
) => ({
  header,
  definition: `it("${header}", () => {
    const ${singleLowerCamel} = ${singleUpperCamel}Factory(),
      state = ${singleLowerCamel}Slice.reducer(initial${singleUpperCamel}StoreStateState, set${singleUpperCamel}(${singleLowerCamel}));
    expect(state.${singleLowerCamel}).toEqual(${singleLowerCamel});
  });`,
});

const setManyTest = (
  {
    singleUpperCamel,
    singleLowerCamel,
    pluralLowerCamel,
    pluralUpperCamel,
    appstate,
  }: StringOnlyMap,
  header = `set${singleUpperCamel}(state: ${appstate}, action: PayloadAction<${singleUpperCamel}>`,
) => ({
  header,
  definition: `it("${header}", () => {
  const ${pluralLowerCamel} = [${singleUpperCamel}Factory(), ${singleUpperCamel}Factory()],
    state = ${singleLowerCamel}Slice.reducer(initial${singleUpperCamel}StoreStateState, set${pluralUpperCamel}(${pluralLowerCamel}));
  expect(state.${pluralLowerCamel}).toEqual(${pluralLowerCamel});
});`,
});

const customReducerTest = (header: string) => `
it("${header}", () => {
    // TODO: implement custom reducer test
})`;

const get_reducers = (generator: ImmutableGenerator) => {
  const { name, generate } = generator,
    reducers = generate?.stateSlice?.reducers,
    appstate = generate?.appstate || "",
    generatedReducers = [setOne, setMany].map((reducer) => reducer({ ...name, appstate })),
    processedReducers = reducers?.map(
      (reducer) =>
        generatedReducers.find((r) => reducer === r.header)?.definition || customReducer(reducer),
    ) as string[];
  log({ level: 8 }, { reducers });
  log({ level: 8 }, { generatedReducers });
  log({ level: 8 }, { processedReducers });
  return processedReducers;
};

const get_reducer_exports = (reducers: string[]) =>
  reducers?.map((r) => typeof r === "string" && r.match(/^\w+/)?.[0]);

const get_reducer_tests = (generator: ImmutableGenerator) => {
  const { name, generate } = generator,
    reducers = generate?.stateSlice?.reducers,
    appstate = generate?.appstate || "",
    generatedReducerTests = [setOneTest, setManyTest].map((reducer) =>
      reducer({ ...name, appstate }),
    ),
    processedReducerTests = reducers?.map(
      (reducer) =>
        generatedReducerTests.find(({ header }) => reducer === header)?.definition ||
        customReducerTest(reducer),
    ) as string[];
  log({ level: 8 }, { reducers });
  log({ level: 8 }, { generatedReducerTests });
  log({ level: 8 }, { processedReducerTests });
  return processedReducerTests;
};

export { get_reducer_exports, get_reducer_tests, get_reducers };
