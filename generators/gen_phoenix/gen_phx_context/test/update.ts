/**
 * Writes the ExUnit tests for a context's update APIs (single and many).
 *
 * @module generators/gen_phoenix/gen_phx_context/test/update
 * @example
 * ```ts
 * import { gen_update_api_tests } from "@/generators/gen_phoenix/gen_phx_context/test/update";
 * const tests = gen_update_api_tests(["update"], genRefData);
 * ```
 */
import { StringOnlyMap, validate } from "@/utils/map";

import { ImmAPI, ApiIdMap, ApiGenFunction } from ".";

const update_many_test = ({
  genLowerSnakePlural,
  genLowerSnake,
  camelName,
  genUpperCamel,
}: StringOnlyMap) => {
  validate({ genLowerSnakePlural, genLowerSnake, camelName, genUpperCamel }, "update_many_test");
  return `
  test "update_${genLowerSnake}/1 updates multiple ${genLowerSnakePlural}" do
    {:ok, ${genLowerSnakePlural}, []} = ${camelName}.create_${genLowerSnake}([@valid_attrs, @valid_attrs])
    ${genLowerSnakePlural} = ${genLowerSnakePlural} |> Enum.map(&Map.merge(@update_attrs, %{id: &1.id}))
    operation = ${camelName}.update_${genLowerSnake}(${genLowerSnakePlural})
    assert {:ok, [%${genUpperCamel}{}, %${genUpperCamel}{}], []} = operation
    partial_operation = ${camelName}.update_${genLowerSnake}(${genLowerSnakePlural} ++ [@fake_attrs])
    assert {:partial_success, [%${genUpperCamel}{}, %${genUpperCamel}{}], [_failed_attrs]} = partial_operation
  end

  test "update_${genLowerSnake}/1 updates a repeated id once, with its last attrs" do
    {:ok, [%{id: id}], []} = ${camelName}.create_${genLowerSnake}([@valid_attrs])
    first = Map.merge(@valid_attrs, %{id: id})
    last = Map.merge(@update_attrs, %{id: id})
    assert {:ok, [%${genUpperCamel}{id: ^id}], []} = ${camelName}.update_${genLowerSnake}([first, last])
    assert Map.take(${camelName}.get_${genLowerSnake}(id), Map.keys(@update_attrs)) == @update_attrs
  end
`;
};

const update_single_test = ({
  genLowerSnakePlural,
  genLowerSnake,
  camelName,
  updateAssertions = "",
}: StringOnlyMap) => {
  validate({ genLowerSnakePlural, genLowerSnake, camelName }, "update_single_test");
  return `
  test "update_${genLowerSnake}/1 updates a single ${genLowerSnake}" do
    {:ok, %{id: id}} = ${camelName}.create_${genLowerSnake}(@valid_attrs)
    operation = ${camelName}.update_${genLowerSnake}(Map.merge(@update_attrs, %{id: id}))
    assert {:ok, result_${genLowerSnake}} = operation
    assert new_${genLowerSnake} = ${camelName}.get_${genLowerSnake}!(result_${genLowerSnake})

    assert new_${genLowerSnake}.id == id
${updateAssertions}
  end
`;
};

const update_api_tests: ImmAPI[] = [
  {
    id: "update_many_test",
    fn: update_many_test,
    header: ({ genLowerSnake, genLowerSnakePlural }: StringOnlyMap) =>
      `update_${genLowerSnake}(${genLowerSnakePlural}) when is_list(${genLowerSnakePlural})`,
  },
  {
    id: "update_single_test",
    fn: update_single_test,
    header: ({ genLowerSnake }: StringOnlyMap) =>
      `update_${genLowerSnake}(attrs) when is_map(attrs)`,
  },
];

const definition_map: ApiIdMap = {
  update_many_test: update_many_test,
  update_single_test: update_single_test,
};

const gen_update_api_tests: ApiGenFunction = (apis, dict) => {
  const computed_apis = update_api_tests
      .map(({ id, fn, header }) => ({ id, def: fn(dict), header: header(dict) }))
      .filter(({ header }) => apis.includes(header)),
    requested_ids = computed_apis.map(({ id }) => id || ""),
    definitions = requested_ids.map((id) => definition_map[id](dict)).join("\n");

  return {
    result: definitions,
    remaining_apis: apis.filter((api) => !computed_apis.map(({ header }) => header).includes(api)),
  };
};

export { gen_update_api_tests };
