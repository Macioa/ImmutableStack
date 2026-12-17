/**
 * Builds the selector headers, definitions, exports and tests for an entity's Redux slice from the selectors its genfile lists.
 *
 * @module generators/gen_react/state/selectors
 * @example
 * ```ts
 * import { get_selectors } from "@/generators/gen_react/state/selectors";
 * const selectors = get_selectors(generator);
 * ```
 */
import { ImmutableGenerator } from "@/commands/immutable_gen";
import { log } from "@/utils/logger";
import { StringOnlyMap } from "@/utils/map";

const getOne = ({ singleUpperCamel, singleLowerCamel }: StringOnlyMap) => ({
  header: `select${singleUpperCamel} = (state: GenericAppState)`,
  definition: `const select${singleUpperCamel} = (state: GenericAppState) => state.${`${singleUpperCamel}Store`}.${singleLowerCamel};`,
});

const getMany = ({ pluralUpperCamel, singleUpperCamel, pluralLowerCamel }: StringOnlyMap) => ({
  header: `select${pluralUpperCamel} = (state: GenericAppState)`,
  definition: `const select${pluralUpperCamel} = (state: GenericAppState) => state.${singleUpperCamel}Store.${pluralLowerCamel}`,
});

const getManyPage = ({ pluralUpperCamel, singleUpperCamel, pluralLowerCamel }: StringOnlyMap) => ({
  header: `select${pluralUpperCamel}Page = (state: GenericAppState)`,
  definition: `const select${pluralUpperCamel}Page = (state: GenericAppState) => state.${singleUpperCamel}Store.${pluralLowerCamel}Page;`,
});

const PAGE_SELECTORS = [getManyPage];

const customSelector = (header: string) => `const ${header} => {
      // TODO: implement custom selector 
      return state;   
  }`;

const getOneTest = (
  { singleUpperCamel, singleLowerCamel }: StringOnlyMap,
  header = `select${singleUpperCamel} = (state: GenericAppState)`,
) => ({
  header,
  definition: `it("${header}", () => {
  const ${singleLowerCamel} = ${singleUpperCamel}Factory(),
    state = ${singleLowerCamel}Slice.reducer(initial${singleUpperCamel}StoreStateState, set${singleUpperCamel}(${singleLowerCamel})),
    selected${singleUpperCamel} = select${singleUpperCamel}({ ${singleUpperCamel}Store: state });
  expect(selected${singleUpperCamel}).toEqual(${singleLowerCamel});
});`,
});

const getManyTest = (
  { singleUpperCamel, singleLowerCamel, pluralUpperCamel }: StringOnlyMap,
  header = `select${pluralUpperCamel} = (state: GenericAppState)`,
) => ({
  header,
  definition: `it("select${singleUpperCamel}s", () => {
  const ${singleLowerCamel}s = [${singleUpperCamel}Factory(), ${singleUpperCamel}Factory()],
    state = ${singleLowerCamel}Slice.reducer(initial${singleUpperCamel}StoreStateState, set${singleUpperCamel}s(${singleLowerCamel}s)),
    selected${singleUpperCamel}s = select${singleUpperCamel}s({ ${singleUpperCamel}Store: state });
  expect(selected${singleUpperCamel}s).toEqual(${singleLowerCamel}s);
});`,
});

const getManyPageTest = (
  { singleUpperCamel, singleLowerCamel, pluralUpperCamel }: StringOnlyMap,
  header = `select${pluralUpperCamel}Page = (state: GenericAppState)`,
) => ({
  header,
  definition: `it("select${pluralUpperCamel}Page", () => {
  const page = { page_number: 2, page_size: 100, total_entries: 250, total_pages: 3 },
    state = ${singleLowerCamel}Slice.reducer(initial${singleUpperCamel}StoreStateState, set${pluralUpperCamel}Page(page));
  expect(select${pluralUpperCamel}Page({ ${singleUpperCamel}Store: state })).toEqual(page);
});`,
});

const with_unlisted_selectors = (generator: ImmutableGenerator) => {
  const { name, generate } = generator,
    appstate = generate?.appstate || "",
    listed = generate?.stateSlice?.selectors || [],
    needed = generate?.requests ? PAGE_SELECTORS : [];
  return [
    ...listed,
    ...needed.map((s) => s({ ...name, appstate }).header).filter((h) => !listed.includes(h)),
  ];
};

const customSelectorTest = (header: string) => `
it("${header}", () => {
    // TODO: implement custom selector test
})`;

const get_selectors = (generator: ImmutableGenerator) => {
  const { name, generate } = generator,
    selectors = with_unlisted_selectors(generator),
    appstate = generate?.appstate || "",
    generatedSelectors = [getOne, getMany, ...PAGE_SELECTORS].map((selector) =>
      selector({ ...name, appstate }),
    ),
    processedSelectors = selectors?.map(
      (selector) =>
        generatedSelectors.find((r) => selector === r.header)?.definition ||
        customSelector(selector),
    );

  return processedSelectors;
};

const get_selector_exports = (selectors: string[]) =>
  selectors?.map((r) => typeof r === "string" && r.match(/(?<=\bconst\s)\w+/)?.[0]);

const get_selector_tests = async (generator: ImmutableGenerator) => {
  const { name, generate } = generator,
    selectors = with_unlisted_selectors(generator),
    appstate = generate?.appstate || "",
    generatedSelectorTests = [getOneTest, getManyTest, getManyPageTest].map((selector) =>
      selector({ ...name, appstate }),
    ),
    processedSelectorTests = selectors?.map(
      (selector) =>
        generatedSelectorTests.find((r) => selector === r.header)?.definition ||
        customSelectorTest(selector),
    );
  log({ level: 8 }, { selectors });

  log({ level: 8 }, { generatedSelectorTests });

  log({ level: 8 }, { processedSelectorTests });

  return processedSelectorTests;
};

export { get_selector_exports, get_selector_tests, get_selectors };
