/**
 * Defines the custom controller route, a stub function with a TODO body.
 *
 * @module generators/gen_phoenix/gen_phx_controller/custom_route
 * @example
 * ```ts
 * import { route } from "@/generators/gen_phoenix/gen_phx_controller/custom_route";
 * const code = route.fn({ header: "archive(conn, params)" });
 * ```
 */
import { ImmRoute } from ".";
import { StringOnlyMap, validate } from "@/utils/map";

const custom = ({ header }: StringOnlyMap) => {
  validate({ header }, "custom");
  return `\n    def ${header} do\n        # TODO: Provide function definition here\n    end\n`;
};

const route: ImmRoute = {
  id: "custom",
  fn: custom,
  header: ({ header }) => header,
};
export { route };
