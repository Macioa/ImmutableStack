/**
 * Defines the show controller routes (single and list).
 *
 * @module generators/gen_phoenix/gen_phx_controller/show_route
 * @example
 * ```ts
 * import { routes } from "@/generators/gen_phoenix/gen_phx_controller/show_route";
 * const code = routes.map(({ fn }) => fn(dict));
 * ```
 */
import { StringOnlyMap, validate } from "@/utils/map";
import { ImmRoute } from ".";
import { compute_header } from "@/utils/gen_header";

const show_list = ({ pluralNameSnake, context, genName }: StringOnlyMap) => {
  validate({ pluralNameSnake, context, genName }, "show_list");
  return `
    def show(conn, ${genName}_list) when is_list(${genName}_list) do
      ${pluralNameSnake} = ${context}.get_${genName}!(${genName}_list)
      render(conn, :show, ${pluralNameSnake}: ${pluralNameSnake})
    end
  `;
};

const show = ({ genName, context }: StringOnlyMap) => {
  validate({ genName, context }, "show");
  return `
    def show(conn, %{"id" => id}) do
        case ${context}.get_${genName}(id) do
          nil -> {:error, :not_found}
          ${genName} -> render(conn, :show, ${genName}: ${genName})
        end
    end
`;
};

const routes: ImmRoute[] = [
  {
    id: "show_list",
    fn: show_list,
    header: (dict) => compute_header(dict, show_list),
  },
  {
    id: "show",
    fn: show,
    header: (dict) => compute_header(dict, show),
  },
];

export { routes };
