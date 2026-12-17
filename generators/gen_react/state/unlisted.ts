/**
 * Shared by the reducer and selector builders: whether an entity's list is paged, the page details
 * its state tests use, and the generated headers an entity needs that its genfile didn't list.
 *
 * @module generators/gen_react/state/unlisted
 * @example
 * ```ts
 * import { pages, with_unlisted } from "@/generators/gen_react/state/unlisted";
 * const reducers = with_unlisted(generator, listed, pages(generator.generate) ? [setManyPage] : []);
 * ```
 */
import { ImmutableGenerator } from "@/commands/immutable_gen";
import { StringOnlyMap } from "@/utils/map";

type HeaderBuilder = (names: StringOnlyMap) => { header: string };

const SAMPLE_PAGE = "{ page_number: 2, page_size: 100, total_entries: 250, total_pages: 3 }";

const pages = (generate: ImmutableGenerator["generate"]) => !!generate?.requests;

const with_unlisted = (
  generator: ImmutableGenerator,
  listed: string[],
  needed: HeaderBuilder[],
) => {
  const { name, generate } = generator,
    appstate = generate?.appstate || "";
  return [
    ...listed,
    ...needed
      .map((builder) => builder({ ...name, appstate }).header)
      .filter((header) => !listed.includes(header)),
  ];
};

export { SAMPLE_PAGE, pages, with_unlisted };
