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

// stream_insert: replaces the record in place when listed, else adds it at "at" (0 first, -1 or none last)
const insertOne = ({ singleUpperCamel, singleLowerCamel, pluralLowerCamel, appstate }: StringOnlyMap) => ({
  header: `insert${singleUpperCamel}(state: ${appstate}, action: PayloadAction<{ ${singleLowerCamel}: ${singleUpperCamel}; at?: number }>`,
  definition: `insert${singleUpperCamel}(state: ${appstate}, action: PayloadAction<{ ${singleLowerCamel}: ${singleUpperCamel}; at?: number }>) {
          const { ${singleLowerCamel}, at } = action.payload,
            index = state.${pluralLowerCamel}.findIndex(({ id }) => id === ${singleLowerCamel}.id);

          if (index >= 0) state.${pluralLowerCamel}[index] = ${singleLowerCamel};
          else if (at === undefined || at < 0) state.${pluralLowerCamel}.push(${singleLowerCamel});
          else state.${pluralLowerCamel}.splice(at, 0, ${singleLowerCamel});
        }`,
});

// stream_delete
const removeOne = ({ singleUpperCamel, pluralLowerCamel, appstate }: StringOnlyMap) => ({
  header: `remove${singleUpperCamel}(state: ${appstate}, action: PayloadAction<${singleUpperCamel}>`,
  definition: `remove${singleUpperCamel}(state: ${appstate}, action: PayloadAction<${singleUpperCamel}>) {
          state.${pluralLowerCamel} = state.${pluralLowerCamel}.filter(({ id }) => id !== action.payload.id);
        }`,
});

// liveRequests needs insert and remove: they are added when the genfile does not list them
const with_live_reducers = (generator: ImmutableGenerator) => {
  const { name, generate } = generator,
    appstate = generate?.appstate || "",
    listed = generate?.stateSlice?.reducers || [],
    live = generate?.liveRequests
      ? [insertOne, removeOne].map((r) => r({ ...name, appstate }).header).filter((h) => !listed.includes(h))
      : [];
  return [...listed, ...live];
};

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

const insertOneTest = ({ singleUpperCamel, singleLowerCamel, pluralLowerCamel, appstate }: StringOnlyMap) => ({
  header: insertOne({ singleUpperCamel, singleLowerCamel, pluralLowerCamel, appstate }).header,
  definition: `it("insert${singleUpperCamel} adds at the start, then replaces in place", () => {
  const first = ${singleUpperCamel}Factory({ id: 1 }),
    second = ${singleUpperCamel}Factory({ id: 2 }),
    added = [first, second].reduce(
      (state, ${singleLowerCamel}) => ${singleLowerCamel}Slice.reducer(state, insert${singleUpperCamel}({ ${singleLowerCamel}, at: 0 })),
      initial${appstate}State,
    ),
    replaced = ${singleLowerCamel}Slice.reducer(added, insert${singleUpperCamel}({ ${singleLowerCamel}: { ...first } }));
  expect(added.${pluralLowerCamel}).toEqual([second, first]);
  expect(replaced.${pluralLowerCamel}).toEqual([second, first]);
});`,
});

const removeOneTest = ({ singleUpperCamel, singleLowerCamel, pluralLowerCamel, pluralUpperCamel, appstate }: StringOnlyMap) => ({
  header: removeOne({ singleUpperCamel, pluralLowerCamel, appstate }).header,
  definition: `it("remove${singleUpperCamel} drops the record by id", () => {
  const kept = ${singleUpperCamel}Factory({ id: 1 }),
    gone = ${singleUpperCamel}Factory({ id: 2 }),
    state = ${singleLowerCamel}Slice.reducer(
      ${singleLowerCamel}Slice.reducer(initial${appstate}State, set${pluralUpperCamel}([kept, gone])),
      remove${singleUpperCamel}(gone),
    );
  expect(state.${pluralLowerCamel}).toEqual([kept]);
});`,
});

const customReducerTest = (header: string) => `
it("${header}", () => {
    // TODO: implement custom reducer test
})`;

const get_reducers = (generator: ImmutableGenerator) => {
  const { name, generate } = generator,
    reducers = with_live_reducers(generator),
    appstate = generate?.appstate || "",
    generatedReducers = [setOne, setMany, insertOne, removeOne].map((reducer) =>
      reducer({ ...name, appstate }),
    ),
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
    reducers = with_live_reducers(generator),
    appstate = generate?.appstate || "",
    generatedReducerTests = [setOneTest, setManyTest, insertOneTest, removeOneTest].map((reducer) =>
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
