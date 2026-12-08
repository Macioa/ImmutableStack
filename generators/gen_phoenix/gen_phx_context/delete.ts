/**
 * Builds the delete functions (single, by id and many) for a generated Phoenix context.
 *
 * @module generators/gen_phoenix/gen_phx_context/delete
 * @example
 * ```ts
 * import { gen_delete_apis } from "@/generators/gen_phoenix/gen_phx_context/delete";
 * const code = gen_delete_apis(apis, dict);
 * ```
 */
import { StringOnlyMap, validate } from "@/utils/map";
import { compute_header } from "@/utils/gen_header";
import { ImmAPI, ApiIdMap, ApiGenFunction } from ".";
import { broadcast, broadcast_deleted } from "./live";

const comment_main = ({ pluralNameSnake }: StringOnlyMap, examples: string) => {
  validate({ pluralNameSnake }, "comment_main");
  return `
  @doc """
    Delete ${pluralNameSnake} by id.

    ## Examples
    ${examples}
    """
`;
};

const comment_many = ({ genName, genCamelName }: StringOnlyMap) => {
  validate({ genName, genCamelName }, "comment_many");
  return `
  ## Examples
      iex> delete_${genName}([${genName}, ${genName}])
      {:ok, [%${genCamelName}{}, %${genCamelName}{}]}
`;
};

const comment_single = ({ genName, genCamelName }: StringOnlyMap) => {
  validate({ genName, genCamelName }, "comment_single");
  return `
  ## Examples
      iex> delete_${genName}(${genName})
      {:ok, %${genCamelName}{}}
      iex> delete_${genName}(${genName})
      {:error, %Ecto.Changeset{}}
`;
};

const delete_many = (dict: StringOnlyMap) => {
  const { genName, pluralNameSnake, genCamelName } = dict;
  validate({ genName, pluralNameSnake, genCamelName }, "delete_many");
  return `
  def delete_${genName}(${pluralNameSnake}) when is_list(${pluralNameSnake}) do
    ${pluralNameSnake}
    |> Chunk.apply(fn ${genName}_chunk ->
      ids = MapUtil.id_list_from(${genName}_chunk)
      {count, deleted} = from(b in ${genCamelName}, where: b.id in ^ids, select: b) |> Repo.delete_all()
      ${broadcast_deleted(dict, "deleted")}
      Chunk.count_result(count, length(ids))
    end)
    |> Chunk.flat_reduce()
    |> case do
      {:error, _, _} -> {:error, :not_found}
      result -> result
    end
  end
`;
};

const delete_single = ({ genName }: StringOnlyMap) => {
  validate({ genName }, "delete_single");
  return `
  def delete_${genName}(${genName}_params) when is_map(${genName}_params), do:  MapUtil.get(${genName}_params, :id) |> delete_${genName}
`;
};

const delete_single_by_id = (dict: StringOnlyMap) => {
  const { genName, genCamelName } = dict;
  validate({ genName, genCamelName }, "delete_single_by_id");
  return `
    def delete_${genName}(id) when is_binary(id) do
      from(b in ${genCamelName}, where: b.id == ^id, select: b)
      |> Repo.delete_all()
      |> case do
        {1, [${genName}]} -> ${genName}${broadcast(dict, "deleted")}
        {0, []} -> {:error, :not_found}
      end
    end
    `;
};

const delete_apis: ImmAPI[] = [
  {
    id: "delete_many",
    fn: delete_many,
    header: (dict: StringOnlyMap) => compute_header(dict, delete_many),
  },
  {
    id: "delete_single",
    fn: delete_single,
    header: (dict: StringOnlyMap) => compute_header(dict, delete_single),
  },
  {
    id: "delete_single_by_id",
    fn: delete_single_by_id,
    header: (dict: StringOnlyMap) => compute_header(dict, delete_single_by_id),
  },
];

const comment_map: ApiIdMap = {
  delete_many: comment_many,
  delete_single: comment_single,
  delete_single_by_id: comment_single,
};

const definition_map: ApiIdMap = {
  delete_many: delete_many,
  delete_single: delete_single,
  delete_single_by_id: delete_single_by_id,
};

const gen_delete_apis: ApiGenFunction = (apis, dict) => {
  const computed_apis = delete_apis
      .map(({ id, fn, header }) => ({ id, def: fn(dict), header: header(dict) }))
      .filter(({ header }) => apis.includes(header)),
    requested_ids = computed_apis.map(({ id }) => id || ""),
    examples = requested_ids.map((id) => comment_map[id](dict)).join("\n"),
    comments = comment_main(dict, examples),
    definitions = requested_ids.map((id) => definition_map[id](dict)).join("\n");

  return {
    result: comments + "\n" + definitions,
    remaining_apis: apis.filter((api) => !computed_apis.map(({ header }) => header).includes(api)),
  };
};

export { gen_delete_apis };
