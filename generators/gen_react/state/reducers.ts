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

const mountMany = ({
  pluralUpperCamel,
  singleUpperCamel,
  pluralLowerCamel,
  appstate,
}: StringOnlyMap) => ({
  header: `mount${pluralUpperCamel}(state: ${appstate}, action: PayloadAction<${singleUpperCamel}[]>`,
  definition: `mount${pluralUpperCamel}(state: ${appstate}, action: PayloadAction<${singleUpperCamel}[]>) {
          state.${pluralLowerCamel} = reconcile(state.${pluralLowerCamel}, action.payload);
        }`,
});

const insertMany = ({
  pluralUpperCamel,
  singleUpperCamel,
  pluralLowerCamel,
  appstate,
}: StringOnlyMap) => ({
  header: `insert${pluralUpperCamel}(state: ${appstate}, action: PayloadAction<{ ${pluralLowerCamel}: ${singleUpperCamel}[]; at?: number }>`,
  definition: `insert${pluralUpperCamel}(state: ${appstate}, action: PayloadAction<{ ${pluralLowerCamel}: ${singleUpperCamel}[]; at?: number }>) {
          const { ${pluralLowerCamel}, at } = action.payload;
          state.${pluralLowerCamel} = upsertAllAt(state.${pluralLowerCamel}, ${pluralLowerCamel}, at);
        }`,
});

const removeMany = ({ pluralUpperCamel, pluralLowerCamel, appstate }: StringOnlyMap) => ({
  header: `remove${pluralUpperCamel}(state: ${appstate}, action: PayloadAction<string[]>`,
  definition: `remove${pluralUpperCamel}(state: ${appstate}, action: PayloadAction<string[]>) {
          state.${pluralLowerCamel} = withoutIds(state.${pluralLowerCamel}, action.payload);
        }`,
});

const setManyPage = ({ pluralUpperCamel, pluralLowerCamel, appstate }: StringOnlyMap) => ({
  header: `set${pluralUpperCamel}Page(state: ${appstate}, action: PayloadAction<PageMeta | null>`,
  definition: `set${pluralUpperCamel}Page(state: ${appstate}, action: PayloadAction<PageMeta | null>) {
          state.${pluralLowerCamel}Page = action.payload;
        }`,
});

const LIVE_REDUCERS = [mountMany, insertMany, removeMany];

const PAGE_REDUCERS = [setManyPage];

const with_unlisted_reducers = (generator: ImmutableGenerator) => {
  const { name, generate } = generator,
    appstate = generate?.appstate || "",
    listed = generate?.stateSlice?.reducers || [],
    needed = [
      ...(generate?.liveRequests ? LIVE_REDUCERS : []),
      ...(generate?.requests ? PAGE_REDUCERS : []),
    ];
  return [
    ...listed,
    ...needed.map((r) => r({ ...name, appstate }).header).filter((h) => !listed.includes(h)),
  ];
};

const customReducer = (header: string) => {
  const [, payloadArg] = header.match(/,\s*(\w+)\s*:/) || [];
  return `${header} {
      // TODO: implement custom reducer ${payloadArg ? `\n      void ${payloadArg};` : ""}
      return state;
    }`;
};

const setOneTest = (names: StringOnlyMap) => {
  const { singleUpperCamel, singleLowerCamel } = names,
    { header } = setOne(names);
  return {
    header,
    definition: `it("${header}", () => {
    const ${singleLowerCamel} = ${singleUpperCamel}Factory(),
      state = ${singleLowerCamel}Slice.reducer(initial${singleUpperCamel}StoreStateState, set${singleUpperCamel}(${singleLowerCamel}));
    expect(state.${singleLowerCamel}).toEqual(${singleLowerCamel});
  });`,
  };
};

const setManyTest = (names: StringOnlyMap) => {
  const { singleUpperCamel, singleLowerCamel, pluralLowerCamel, pluralUpperCamel } = names,
    { header } = setMany(names);
  return {
    header,
    definition: `it("${header}", () => {
  const ${pluralLowerCamel} = [${singleUpperCamel}Factory(), ${singleUpperCamel}Factory()],
    state = ${singleLowerCamel}Slice.reducer(initial${singleUpperCamel}StoreStateState, set${pluralUpperCamel}(${pluralLowerCamel}));
  expect(state.${pluralLowerCamel}).toEqual(${pluralLowerCamel});
});`,
  };
};

const mountManyTest = (names: StringOnlyMap) => {
  const { singleUpperCamel, singleLowerCamel, pluralLowerCamel, pluralUpperCamel, appstate } =
      names,
    { header } = mountMany(names);
  return {
    header,
    definition: `it("mount${pluralUpperCamel} keeps unchanged records by reference", () => {
  const same = ${singleUpperCamel}Factory({ id: 1 }),
    changed = ${singleUpperCamel}Factory({ id: 2 }),
    before = ${singleLowerCamel}Slice.reducer(initial${appstate}State, set${pluralUpperCamel}([same, changed])),
    after = ${singleLowerCamel}Slice.reducer(before, mount${pluralUpperCamel}([{ ...same }, ${singleUpperCamel}Factory({ id: 2 })]));
  expect(after.${pluralLowerCamel}[0]).toBe(before.${pluralLowerCamel}[0]);
  expect(after.${pluralLowerCamel}).toHaveLength(2);
});`,
  };
};

const insertManyTest = (names: StringOnlyMap) => {
  const { singleUpperCamel, singleLowerCamel, pluralLowerCamel, pluralUpperCamel, appstate } =
      names,
    { header } = insertMany(names);
  return {
    header,
    definition: `it("insert${pluralUpperCamel} adds at the start, then replaces in place", () => {
  const first = ${singleUpperCamel}Factory({ id: 1 }),
    second = ${singleUpperCamel}Factory({ id: 2 }),
    added = ${singleLowerCamel}Slice.reducer(initial${appstate}State, insert${pluralUpperCamel}({ ${pluralLowerCamel}: [first, second], at: 0 })),
    replaced = ${singleLowerCamel}Slice.reducer(added, insert${pluralUpperCamel}({ ${pluralLowerCamel}: [{ ...first }] }));
  expect(added.${pluralLowerCamel}).toEqual([second, first]);
  expect(replaced.${pluralLowerCamel}).toEqual([second, first]);
});`,
  };
};

const removeManyTest = (names: StringOnlyMap) => {
  const { singleUpperCamel, singleLowerCamel, pluralLowerCamel, pluralUpperCamel, appstate } =
      names,
    { header } = removeMany(names);
  return {
    header,
    definition: `it("remove${pluralUpperCamel} drops the records by id", () => {
  const kept = ${singleUpperCamel}Factory({ id: 1 }),
    gone = ${singleUpperCamel}Factory({ id: 2 }),
    state = ${singleLowerCamel}Slice.reducer(
      ${singleLowerCamel}Slice.reducer(initial${appstate}State, set${pluralUpperCamel}([kept, gone])),
      remove${pluralUpperCamel}(["2"]),
    );
  expect(state.${pluralLowerCamel}).toEqual([kept]);
});`,
  };
};

const setManyPageTest = (names: StringOnlyMap) => {
  const { singleLowerCamel, pluralLowerCamel, pluralUpperCamel, appstate } = names,
    { header } = setManyPage(names);
  return {
    header,
    definition: `it("set${pluralUpperCamel}Page keeps the page details", () => {
  const page = { page_number: 2, page_size: 100, total_entries: 250, total_pages: 3 },
    state = ${singleLowerCamel}Slice.reducer(initial${appstate}State, set${pluralUpperCamel}Page(page));
  expect(state.${pluralLowerCamel}Page).toEqual(page);
});`,
  };
};

const customReducerTest = (header: string) => `
it("${header}", () => {
    // TODO: implement custom reducer test
})`;

const get_reducers = (generator: ImmutableGenerator) => {
  const { name, generate } = generator,
    reducers = with_unlisted_reducers(generator),
    appstate = generate?.appstate || "",
    generatedReducers = [setOne, setMany, ...LIVE_REDUCERS, ...PAGE_REDUCERS].map((reducer) =>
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
    reducers = with_unlisted_reducers(generator),
    appstate = generate?.appstate || "",
    generatedReducerTests = [
      setOneTest,
      setManyTest,
      mountManyTest,
      insertManyTest,
      removeManyTest,
      setManyPageTest,
    ].map((reducer) => reducer({ ...name, appstate })),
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
