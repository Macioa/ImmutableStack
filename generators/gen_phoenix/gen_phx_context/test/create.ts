/**
 * Writes the ExUnit tests for a context's create APIs (single and many).
 *
 * @module generators/gen_phoenix/gen_phx_context/test/create
 * @example
 * ```ts
 * import { gen_create_api_tests } from "@/generators/gen_phoenix/gen_phx_context/test/create";
 * const tests = gen_create_api_tests(["create"], genRefData);
 * ```
 */
import { StringOnlyMap, validate } from "@/utils/map";
import { ImmAPI, ApiIdMap, ApiGenFunction } from ".";
import { requested_apis, render_apis } from "../requested_apis";

const partial_success_test = ({
  camelName,
  genLowerSnakePlural,
  genLowerSnake,
  genUpperCamel,
}: StringOnlyMap) => `
  test "create_${genLowerSnake}/1 creates some ${genLowerSnakePlural} with partial success" do
    operation = ${camelName}.create_${genLowerSnake}([@valid_attrs, @invalid_attrs])
    assert {:partial_success, [%${genUpperCamel}{}], [%Ecto.Changeset{}]} = operation
  end
`;

/** An entity whose rows are valid without any field has no invalidAttrs, so no partial success */
const create_many_test = (dict: StringOnlyMap) => {
  const { camelName, genLowerSnakePlural, genLowerSnake, genUpperCamel, invalidAttrs } = dict;
  validate({ camelName, genLowerSnakePlural, genLowerSnake, genUpperCamel }, "create_many_test");

  return `
  test "create_${genLowerSnake}/1 creates multiple ${genLowerSnakePlural}" do
    operation = ${camelName}.create_${genLowerSnake}([@valid_attrs, @valid_attrs])
    assert {:ok, [%${genUpperCamel}{}, %${genUpperCamel}{}], []} = operation
  end
${invalidAttrs ? partial_success_test(dict) : ""}`;
};

const create_single_test = ({ camelName, genLowerSnake, genUpperCamel }: StringOnlyMap) => {
  validate({ camelName, genLowerSnake, genUpperCamel }, "create_single_test");
  return `
 test "create_${genLowerSnake}/1 creates a single ${genLowerSnake}" do
    operation = ${camelName}.create_${genLowerSnake}(@valid_attrs)
    assert {:ok, %${genUpperCamel}{}} = operation
  end
`;
};

const create_api_tests: ImmAPI[] = [
  {
    id: "create_many_test",
    fn: create_many_test,
    header: ({ genLowerSnake }: StringOnlyMap) =>
      `create_${genLowerSnake}(attrs) when is_list(attrs)`,
  },
  {
    id: "create_single_test",
    fn: create_single_test,
    header: ({ genLowerSnake }: StringOnlyMap) =>
      `create_${genLowerSnake}(${genLowerSnake}_params) when is_map(${genLowerSnake}_params)`,
  },
];

const definition_map: ApiIdMap = {
  create_many_test,
  create_single_test,
};

const gen_create_api_tests: ApiGenFunction = (apis, dict) => {
  const { requested_ids, remaining_apis } = requested_apis(create_api_tests, apis, dict);
  return { result: render_apis(requested_ids, definition_map, dict), remaining_apis };
};

export { gen_create_api_tests };
