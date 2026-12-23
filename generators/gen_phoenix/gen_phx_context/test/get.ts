/**
 * Writes the ExUnit tests for a context's get APIs (single, by id and many).
 *
 * @module generators/gen_phoenix/gen_phx_context/test/get
 * @example
 * ```ts
 * import { gen_get_api_tests } from "@/generators/gen_phoenix/gen_phx_context/test/get";
 * const tests = gen_get_api_tests(["get"], genRefData);
 * ```
 */
import { StringOnlyMap, validate } from "@/utils/map";

import { ImmAPI, ApiIdMap, ApiGenFunction } from ".";
import { requested_apis, render_apis } from "../requested_apis";

const get_many_test = ({
  genLowerSnake,
  camelName,
  genLowerSnakePlural,
  genUpperCamel,
}: StringOnlyMap) => {
  validate({ genLowerSnake, camelName, genLowerSnakePlural, genUpperCamel }, "get_many_test");
  return `
  test "get_${genLowerSnake}!/1 returns the ${genLowerSnakePlural} with given ${genLowerSnakePlural}" do
    {:ok, ${genLowerSnakePlural}, []} = ${camelName}.create_${genLowerSnake}([@valid_attrs, @valid_attrs])
    valid_operation = ${camelName}.get_${genLowerSnake}!(${genLowerSnakePlural})
    assert [%${genUpperCamel}{}, %${genUpperCamel}{}] = valid_operation
    found_without_missing = ${camelName}.get_${genLowerSnake}!(${genLowerSnakePlural} ++ [@fake_attrs])
    assert [%${genUpperCamel}{}, %${genUpperCamel}{}] = found_without_missing
  end

  test "get_${genLowerSnake}!/1 returns the ${genLowerSnakePlural} with given ids" do
    {:ok, ${genLowerSnakePlural}, []} = ${camelName}.create_${genLowerSnake}([@valid_attrs, @valid_attrs])
    ${genLowerSnakePlural} = ${genLowerSnakePlural} |> Enum.map(&Map.get(&1, :id))
    valid_operation = ${camelName}.get_${genLowerSnake}!(${genLowerSnakePlural})
    assert [%${genUpperCamel}{}, %${genUpperCamel}{}] = valid_operation
    found_without_missing = ${camelName}.get_${genLowerSnake}!(${genLowerSnakePlural} ++ [@fake_id])
    assert [%${genUpperCamel}{}, %${genUpperCamel}{}] = found_without_missing
  end
`;
};

const get_single_test = ({ genLowerSnake, camelName, genUpperCamel }: StringOnlyMap) => {
  validate({ genLowerSnake, camelName, genUpperCamel }, "get_single_test");
  return `
  test "get_${genLowerSnake}!/1 returns the ${genLowerSnake} with given ${genLowerSnake}" do
    {:ok, ${genLowerSnake}} = ${camelName}.create_${genLowerSnake}(@valid_attrs)
    valid_operation = ${camelName}.get_${genLowerSnake}!(${genLowerSnake})
    assert %${genUpperCamel}{} = valid_operation

    assert_raise Ecto.NoResultsError, fn ->
      ${camelName}.get_${genLowerSnake}!(@fake_attrs)
    end
  end
    `;
};

const get_single_by_id_test = ({ genLowerSnake, camelName, genUpperCamel }: StringOnlyMap) => {
  validate({ genLowerSnake, camelName, genUpperCamel }, "get_single_by_id_test");
  return `
  test "get_${genLowerSnake}!/1 returns the ${genLowerSnake} with given id" do
    {:ok, ${genLowerSnake}} = ${camelName}.create_${genLowerSnake}(@valid_attrs)
    valid_operation = ${camelName}.get_${genLowerSnake}!(${genLowerSnake}.id)
    assert %${genUpperCamel}{} = valid_operation

    assert_raise Ecto.NoResultsError, fn ->
      ${camelName}.get_${genLowerSnake}!(@fake_id)
    end
  end  
`;
};

const get_api_tests: ImmAPI[] = [
  {
    id: "get_many_test",
    fn: get_many_test,
    header: ({ genLowerSnake, genLowerSnakePlural }: StringOnlyMap) =>
      `get_${genLowerSnake}!(${genLowerSnakePlural}) when is_list(${genLowerSnakePlural})`,
  },
  {
    id: "get_single_test",
    fn: get_single_test,
    header: ({ genLowerSnake }: StringOnlyMap) =>
      `get_${genLowerSnake}!(${genLowerSnake}_params) when is_map(${genLowerSnake}_params)`,
  },
  {
    id: "get_single_by_id_test",
    fn: get_single_by_id_test,
    header: ({ genLowerSnake }: StringOnlyMap) => `get_${genLowerSnake}!(id) when is_binary(id)`,
  },
];

const definition_map: ApiIdMap = {
  get_many_test: get_many_test,
  get_single_test: get_single_test,
  get_single_by_id_test: get_single_by_id_test,
};

const gen_get_api_tests: ApiGenFunction = (apis, dict) => {
  const { requested_ids, remaining_apis } = requested_apis(get_api_tests, apis, dict);
  return { result: render_apis(requested_ids, definition_map, dict), remaining_apis };
};

export { gen_get_api_tests };
