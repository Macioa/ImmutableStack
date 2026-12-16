/**
 * Shared by the context and context-test generators: the API generator types, and compose_apis, which runs each API generator over the requested APIs, marks each result for repair and renders whatever is left as custom APIs.
 *
 * @module generators/gen_phoenix/gen_phx_context/compose_apis
 * @example
 * ```ts
 * import { compose_apis } from "@/generators/gen_phoenix/gen_phx_context/compose_apis";
 * const code = compose_apis([gen_create_apis, gen_get_apis], custom_api, ["create", "get"], genRefData);
 * ```
 */
import { StringOnlyMap } from "@/utils/map";
import { CommentType, mark } from "@/utils/mark";
import { log } from "@/utils/logger";

interface ImmAPI {
  id?: string;
  fn: (args: StringOnlyMap) => string;
  header: (args: StringOnlyMap) => string;
}

interface ApiIdMap {
  [key: string]: (dict: StringOnlyMap) => string;
}

interface ApiGenFunction {
  (
    api_list: string[],
    dict: StringOnlyMap,
  ): {
    result: string;
    remaining_apis: string[];
  };
}

/** Wraps generated Elixir in the entity's CONTEXT repair markers */
const mark_context = (str: string, gen_ref_data: StringOnlyMap) =>
  mark({ str, entity: gen_ref_data.genCamelName, type: "CONTEXT" }, "EX" as CommentType);

const compose_apis = (
  gen_apis: ApiGenFunction[],
  custom_api: ImmAPI,
  requested_apis: string[],
  gen_ref_data: StringOnlyMap,
) => {
  log({ level: 7 }, "Requested Apis: ", requested_apis);
  const { computed, remaining_apis } = gen_apis.reduce(
      (acc, apiFn) => {
        log({ level: 8 }, "APIFN REDUCER", acc, apiFn);
        const { computed, remaining_apis } = acc,
          _loggedCom = log({ level: 8 }, "APIFN COM", computed),
          _loggedRem = log({ level: 8 }, "APIFN REM", remaining_apis),
          _loggedRes = log({ level: 8 }, "APIFN RES", apiFn(remaining_apis, gen_ref_data)),
          { result, remaining_apis: new_remaining } = apiFn(remaining_apis, gen_ref_data);
        return {
          computed: computed + mark_context(result, gen_ref_data),
          remaining_apis: new_remaining,
        };
      },
      { computed: "", remaining_apis: requested_apis },
    ),
    custom_apis = remaining_apis
      .map((api) => custom_api.fn({ header: api }))
      .map((api) => mark_context(api, gen_ref_data))
      .join("\n");
  log({ level: 7 }, "Computed Apis: ", computed);
  return computed + "\n" + custom_apis;
};

export { compose_apis };
export type { ImmAPI, ApiIdMap, ApiGenFunction };
