/**
 * Writes the state test file for an entity, covering its generated reducers and selectors.
 *
 * @module generators/gen_react/state/test
 * @example
 * ```ts
 * import { generate_entity_state_tests } from "@/generators/gen_react/state/test";
 * await generate_entity_state_tests(generator, reducers, selectors);
 * ```
 */
import { join } from "@/utils/path";
import { ImmutableGenerator } from "@/commands/immutable_gen";
import { mark } from "@/repair/index";
import { generateFile } from "@/generators/gen_react";

import { get_reducer_exports, get_reducer_tests } from "./reducers";
import { get_selector_exports, get_selector_tests } from "./selectors";

const generate_entity_state_tests = async (
  generator: ImmutableGenerator,
  reducers: string[],
  selectors: string[],
) => {
  const { name, generate, AppData } = generator,
    { singleUpperCamel } = name,
    { stateSlice, factory, test } = generate,
    { LibDir } = AppData;
  if (test) {
    const reducerTests = await get_reducer_tests(generator),
      selectorTests = await get_selector_tests(generator),
      reducerExports = get_reducer_exports(reducers),
      selectorExports = get_selector_exports(selectors),
      content =
        `
    import ${stateSlice?.name || ""}, {
  ${reducerExports.join(", ")},
  ${selectorExports.join(", ")},
  ${factory ? `${singleUpperCamel}Factory` : ""},
  initial${singleUpperCamel}StoreStateState,
} from "./${singleUpperCamel}";
    ` +
        "\n\n" +
        reducerTests
          .map((test) => mark({ str: test, entity: singleUpperCamel, type: "REDUCER TEST" }))
          .join("\n") +
        "\n\n" +
        selectorTests
          ?.map((test) => mark({ str: test, entity: singleUpperCamel, type: "SELECTOR TEST" }))
          ?.join("\n");

    return generateFile({
      filename: `${singleUpperCamel}.test.tsx`,
      dir: join(LibDir, "lib/typescript/state/"),
      content,
    });
  }
};

export { generate_entity_state_tests };
