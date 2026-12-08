/**
 * Builds the update functions (single and many) for a generated Phoenix context.
 *
 * @module generators/gen_phoenix/gen_phx_context/update
 * @example
 * ```ts
 * import { gen_update_apis } from "@/generators/gen_phoenix/gen_phx_context/update";
 * const code = gen_update_apis(apis, dict);
 * ```
 */
import { StringOnlyMap, validate } from "@/utils/map";
import { compute_header } from "@/utils/gen_header";
import { ImmAPI, ApiIdMap, ApiGenFunction } from ".";
import { broadcast } from "./live";

const comment_main = ({ pluralNameSnake }: StringOnlyMap, examples: string) => {
  validate({ pluralNameSnake }, "comment_main");
  return `
  @doc """
    Update ${pluralNameSnake} records.

    ## Examples
    ${examples}
    """
`;
};

const comment_many = ({ genName, pluralNameSnake, genCamelName }: StringOnlyMap) => {
  validate({ genName, pluralNameSnake, genCamelName }, "comment_many");
  return `
update_${genName}(${pluralNameSnake}) when is_list ${pluralNameSnake} -> Updates ${pluralNameSnake} with an array of tuples [{${genName}, attrs}].

## Examples
    iex> update_${genName}([{%{field: new_value}}, {%{field: new_value}}])
    {:ok, [%${genCamelName}{}, %${genCamelName}{}]}
`;
};

const comment_single = ({ genName, genCamelName }: StringOnlyMap) => {
  validate({ genName, genCamelName }, "comment_single");
  return `
update_${genName}(%${genCamelName}{} = ${genName}, attrs) -> Updates a ${genName}.

## Examples
    iex> update_${genName}(${genName}, %{field: new_value})
    {:ok, %${genCamelName}{}}
    iex> update_${genName}(${genName}, %{field: bad_value})
    {:error, %Ecto.Changeset{}}
`;
};

const update_many = (dict: StringOnlyMap) => {
  const { genName, pluralNameSnake, genCamelName } = dict;
  validate({ genName, pluralNameSnake, genCamelName }, "update_many");
  return `
def update_${genName}(${pluralNameSnake}) when is_list(${pluralNameSnake}) do
  ${pluralNameSnake}
  |> Chunk.apply(fn ${genName}_chunk ->
    multi =
      Multi.new()
      |> Multi.run(:initial_query, fn repo, _ ->
        requested_ids = Enum.map(${genName}_chunk, &MapUtil.get(&1, :id))

        # Looked up by id: the database returns rows in any order, and a map keeps this O(n)
        found_${pluralNameSnake} =
          from(b in ${genCamelName}, where: b.id in ^requested_ids)
          |> repo.all()
          |> Map.new(&{&1.id, &1})

        {matched_attrs, unmatched_attrs} =
          Enum.split_with(${genName}_chunk, &Map.has_key?(found_${pluralNameSnake}, MapUtil.get(&1, :id)))

        changesets =
          matched_attrs
          |> Enum.map(&change_${genName}(Map.fetch!(found_${pluralNameSnake}, MapUtil.get(&1, :id)), &1))
          |> Enum.filter(& &1.valid?)

        {:ok, %{changesets: changesets, unmatched: unmatched_attrs}}
      end)
      |> Multi.run(:updates, fn repo, %{initial_query: query_res} ->
        %{
          changesets: changesets,
          unmatched: unmatched_attrs
        } = query_res

        {succeeded, failed_updates} =
          changesets
          |> Enum.map(&repo.update/1)
          |> Enum.reduce({[], []}, fn
            {:ok, ${genName}}, {s, f} -> {[${genName} | s], f}
            {_, changeset}, {s, f} -> {s, [changeset | f]}
          end)

        {:ok, %{succeeded: succeeded, failed: failed_updates ++ unmatched_attrs}}
      end)

    {:ok, %{updates: updates}} = Repo.transaction(multi)
    %{succeeded: succeeded, failed: failed} = updates

    case {succeeded, failed} do
      {succeeded, []} -> {:ok, succeeded, []}
      {[], failed} -> {:error, [], failed}
      {succeeded, failed} -> {:partial_success, succeeded, failed}
    end
  end)
  |> Chunk.flat_reduce()${broadcast(dict, "updated")}
end
`;
};

const update_single = (dict: StringOnlyMap) => {
  const { genName } = dict;
  validate({ genName }, "update_single");
  return `
def update_${genName}(attrs) when is_map(attrs) do
  id = MapUtil.get(attrs, :id)

  if id == nil do
    create_${genName}(attrs)
  else
    case get_${genName}(id) do
      nil ->
        {:error, :not_found}

      ${genName} ->
        changeset = change_${genName}(${genName}, attrs)
        if changeset.valid?, do: Repo.update(changeset)${broadcast(dict, "updated")}, else: {:error, changeset}
    end
  end
end
`;
};

const update_apis: ImmAPI[] = [
  {
    id: "update_many",
    fn: update_many,
    header: (dict: StringOnlyMap) => compute_header(dict, update_many),
  },
  {
    id: "update_single",
    fn: update_single,
    header: (dict: StringOnlyMap) => compute_header(dict, update_single),
  },
];

const comment_map: ApiIdMap = {
  update_many: comment_many,
  update_single: comment_single,
};

const definition_map: ApiIdMap = {
  update_many: update_many,
  update_single: update_single,
};

const gen_update_apis: ApiGenFunction = (apis, dict) => {
  const computed_apis = update_apis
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

export { gen_update_apis };
