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
  |> MapUtil.uniq_by_id()
  |> Chunk.apply(fn ${genName}_chunk ->
    requested_ids = MapUtil.id_list_from(${genName}_chunk)

    ${pluralNameSnake}_by_id =
      from(b in ${genCamelName}, where: b.id in ^requested_ids)
      |> Repo.all()
      |> Map.new(&{&1.id, &1})

    {matched_attrs, unmatched_attrs} =
      Enum.split_with(${genName}_chunk, &Map.has_key?(${pluralNameSnake}_by_id, MapUtil.get(&1, :id)))

    {valid, invalid} =
      matched_attrs
      |> Enum.map(&change_${genName}(Map.fetch!(${pluralNameSnake}_by_id, MapUtil.get(&1, :id)), &1))
      |> Enum.split_with(& &1.valid?)

    {_, updated} =
      Repo.insert_all(${genCamelName}, Chunk.prep_existing(valid),
        on_conflict: {:replace_all_except, [:id, :inserted_at]},
        conflict_target: :id,
        returning: true
      )

    not_found = Enum.map(unmatched_attrs, fn _ -> %${genCamelName}{} |> Ecto.Changeset.change() |> Ecto.Changeset.add_error(:id, "not found") end)
    Chunk.result(updated, invalid ++ not_found)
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
  case MapUtil.get(attrs, :id) do
    nil -> create_${genName}(attrs)
    id -> id |> get_${genName}() |> update_found_${genName}(attrs)
  end
end

defp update_found_${genName}(nil, _attrs), do: {:error, :not_found}

defp update_found_${genName}(${genName}, attrs) do
  case change_${genName}(${genName}, attrs) do
    %{valid?: true} = changeset -> Repo.update(changeset)${broadcast(dict, "updated")}
    changeset -> {:error, changeset}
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
