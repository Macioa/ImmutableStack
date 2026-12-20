/**
 * Builds the get functions (single, by id and many) for a generated Phoenix context.
 *
 * @module generators/gen_phoenix/gen_phx_context/get
 * @example
 * ```ts
 * import { gen_get_apis } from "@/generators/gen_phoenix/gen_phx_context/get";
 * const code = gen_get_apis(apis, dict);
 * ```
 */
import { StringOnlyMap, validate } from "@/utils/map";
import { compute_header } from "@/utils/gen_header";
import { ImmAPI, ApiIdMap, ApiGenFunction } from ".";
import { requested_apis, render_apis } from "./requested_apis";

const comment_main = ({ pluralNameSnake }: StringOnlyMap, examples: string) => {
  validate({ pluralNameSnake }, "comment_main");
  return `
@doc """
    Retrieve ${pluralNameSnake} by id.

    ## Examples
  ${examples}
"""
  `;
};

const comment_many = ({ genName, pluralNameSnake, genCamelName }: StringOnlyMap) => {
  validate({ genName, pluralNameSnake, genCamelName }, "comment_many");
  return `
    get_${genName}!(ids) when is_list(ids) -> Gets specified ${pluralNameSnake}.
    
    iex> get_${genName}!([123, 456])
      [%${genCamelName}{}, %${genCamelName}{}]
      %${genCamelName}{}
`;
};

const comment_single = ({ genName, genCamelName }: StringOnlyMap) => {
  validate({ genName, genCamelName }, "comment_single");
  return `
  get_${genName}!(id) -> Gets a single ${genName}.
      Raises \`Ecto.NoResultsError\` if the ${genCamelName} does not exist.

  ## Examples
      iex> get_${genName}!(123)
      %${genCamelName}{}
      iex> get_${genName}!(456)
      ** (Ecto.NoResultsError)    
`;
};

const get_many = ({ genName, pluralNameSnake, genCamelName }: StringOnlyMap) => {
  validate({ genName, pluralNameSnake, genCamelName }, "get_many");
  return `
  def get_${genName}!(${pluralNameSnake}) when is_list(${pluralNameSnake}) do
    ids = MapUtil.id_list_from(${pluralNameSnake})
    from(b in ${genCamelName}, where: b.id in ^ids)
    |> Repo.all()
  end
`;
};

const get_single = ({ genName, genCamelName }: StringOnlyMap) => {
  validate({ genName, genCamelName }, "get_single");
  return `
  def get_${genName}!(${genName}_params) when is_map(${genName}_params) do
    id = MapUtil.get(${genName}_params, :id) 
    Repo.get!(${genCamelName}, id)
  end
    `;
};

const get_single_by_id = ({ genName, genCamelName }: StringOnlyMap) => {
  validate({ genName, genCamelName }, "get_single_by_id");
  return `
  def get_${genName}!(id) when is_binary(id), do: Repo.get!(${genCamelName}, id)

  def get_${genName}(id) when is_binary(id), do: Repo.get(${genCamelName}, id)
`;
};

const get_apis: ImmAPI[] = [
  {
    id: "get_many",
    fn: get_many,
    header: (dict: StringOnlyMap) => compute_header(dict, get_many),
  },
  {
    id: "get_single",
    fn: get_single,
    header: (dict: StringOnlyMap) => compute_header(dict, get_single),
  },
  {
    id: "get_single_by_id",
    fn: get_single_by_id,
    header: (dict: StringOnlyMap) => compute_header(dict, get_single_by_id),
  },
];

const comment_map: ApiIdMap = {
  get_many: comment_many,
  get_single: comment_single,
  get_single_by_id: comment_single,
};

const definition_map: ApiIdMap = {
  get_many: get_many,
  get_single: get_single,
  get_single_by_id: get_single_by_id,
};

const gen_get_apis: ApiGenFunction = (apis, dict) => {
  const { requested_ids, remaining_apis } = requested_apis(get_apis, apis, dict),
    comments = comment_main(dict, render_apis(requested_ids, comment_map, dict)),
    definitions = render_apis(requested_ids, definition_map, dict);
  return { result: comments + "\n" + definitions, remaining_apis };
};

export { gen_get_apis };
