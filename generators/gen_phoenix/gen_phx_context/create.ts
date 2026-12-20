/**
 * Builds the create functions (single and many) for a generated Phoenix context.
 *
 * @module generators/gen_phoenix/gen_phx_context/create
 * @example
 * ```ts
 * import { gen_create_apis } from "@/generators/gen_phoenix/gen_phx_context/create";
 * const code = gen_create_apis(apis, dict);
 * ```
 */
import { StringOnlyMap, validate } from "@/utils/map";
import { ImmAPI, ApiIdMap, ApiGenFunction } from ".";
import { compute_header } from "@/utils/gen_header";
import { broadcast } from "./live";
import { requested_apis, render_apis } from "./requested_apis";

const comment_main = ({ pluralNameSnake }: StringOnlyMap, examples: string) => {
  validate({ pluralNameSnake }, "comment_main");
  return `
  @doc """
    Create ${pluralNameSnake} by id.

    ## Examples
    ${examples}
    """
`;
};

const comment_many = ({ genName, pluralNameSnake, genCamelName }: StringOnlyMap) => {
  validate({ genName, pluralNameSnake, genCamelName }, "comment_many");
  return `
create_${genName}(attrs) when is_list attrs -> Creates ${pluralNameSnake} from an array of attrs.

  ## Examples
      iex> create_${genName}([%{field: value}, %{field: value}])
      {:ok, [%${genCamelName}{}, %${genCamelName}{}]}
`;
};

const comment_single = ({ genName, genCamelName }: StringOnlyMap) => {
  validate({ genName, genCamelName }, "comment_single");
  return `
 create_${genName}(attrs \\ %{}) -> Creates a ${genName}.

  ## Examples
      iex> create_${genName}(%{field: value})
      {:ok, %${genCamelName}{}}
      iex> create_${genName}(%{field: bad_value})
      {:error, %Ecto.Changeset{}}
`;
};

const create_many = (dict: StringOnlyMap) => {
  const { genName, pluralNameSnake, genCamelName } = dict;
  validate({ genName, pluralNameSnake, genCamelName }, "create_many");
  return `
  def create_${genName}(attrs) when is_list(attrs) do
    attrs
    |> Chunk.apply(fn attr_chunk ->
      {valid, invalid} = attr_chunk |> change_${genName}() |> Enum.split_with(& &1.valid?)
      {_, created} = Repo.insert_all(${genCamelName}, Chunk.prep(valid), returning: true)
      Chunk.result(created, invalid)
    end)
    |> Chunk.flat_reduce()${broadcast(dict, "created")}
  end
`;
};

const create_single = (dict: StringOnlyMap) => {
  const { genName } = dict;
  validate({ genName }, "create_single");
  return `
  def create_${genName}(${genName}_params) when is_map(${genName}_params) do
    case change_${genName}(${genName}_params) do
      %{valid?: true} = changeset -> Repo.insert(changeset)${broadcast(dict, "created")}
      changeset -> {:error, changeset}
    end
  end
`;
};

const create_apis: ImmAPI[] = [
  {
    id: "create_many",
    fn: create_many,
    header: (dict: StringOnlyMap) => compute_header(dict, create_many),
  },
  {
    id: "create_single",
    fn: create_single,
    header: (dict: StringOnlyMap) => compute_header(dict, create_single),
  },
];

const comment_map: ApiIdMap = {
  create_many: comment_many,
  create_single: comment_single,
};

const definition_map: ApiIdMap = {
  create_many,
  create_single,
};

const gen_create_apis: ApiGenFunction = (apis, dict) => {
  const { requested_ids, remaining_apis } = requested_apis(create_apis, apis, dict),
    comments = comment_main(dict, render_apis(requested_ids, comment_map, dict)),
    definitions = render_apis(requested_ids, definition_map, dict);
  return { result: comments + "\n" + definitions, remaining_apis };
};

export { gen_create_apis };
