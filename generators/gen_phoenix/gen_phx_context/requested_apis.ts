/**
 * Picks the context APIs a genfile asks for, for the context and its tests alike.
 *
 * Headers asked for that none of the APIs has are returned separately.
 *
 * @module generators/gen_phoenix/gen_phx_context/requested_apis
 * @example
 * ```ts
 * import { requested_apis } from "@/generators/gen_phoenix/gen_phx_context/requested_apis";
 * const { requested_ids, remaining_apis } = requested_apis(get_apis, apis, dict);
 * ```
 */
import type { StringOnlyMap } from "@/utils/map";
import type { ApiIdMap, ImmAPI } from "./compose_apis";

const requested_apis = (available: ImmAPI[], apis: string[], dict: StringOnlyMap) => {
  const matching = available
      .map(({ id, header }) => ({ id: id || "", header: header(dict) }))
      .filter(({ header }) => apis.includes(header)),
    headers = matching.map(({ header }) => header);
  return {
    requested_ids: matching.map(({ id }) => id),
    remaining_apis: apis.filter((api) => !headers.includes(api)),
  };
};

const render_apis = (ids: string[], text_map: ApiIdMap, dict: StringOnlyMap) =>
  ids.map((id) => text_map[id](dict)).join("\n");

export { requested_apis, render_apis };
