/**
 * Defines the custom context API, a stub function with a TODO body.
 *
 * @module generators/gen_phoenix/gen_phx_context/custom
 * @example
 * ```ts
 * import { api } from "@/generators/gen_phoenix/gen_phx_context/custom";
 * const code = api.fn({ header: "archive(id)" });
 * ```
 */
import { ImmAPI } from ".";
import { StringOnlyMap, validate } from "@/utils/map";

const custom = ({ header }: StringOnlyMap) => {
  validate({ header }, "custom");
  return `\n    def ${header} do\n        # TODO: Provide function definition here\n    end\n`;
};

const api: ImmAPI = {
  id: "custom",
  fn: custom,
  header: ({ header }) => header,
};
export { api };
