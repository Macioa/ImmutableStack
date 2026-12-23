/**
 * Generates the ExUnit test file for an entity's context: picks the requested API tests and wraps them with the entity's test attrs. It is a generator, not a test.
 *
 * @module generators/gen_phoenix/gen_phx_context/test/index
 * @example
 * ```ts
 * import { gen_phx_context_test } from "@/generators/gen_phoenix/gen_phx_context/test/index";
 * await gen_phx_context_test(generator, typeDict);
 * ```
 */
import { join } from "@/utils/path";
import { ImmutableGenerator, ImmutableContext } from "@/commands/immutable_gen";
import { generateFile } from "@/generators/index";
import { StringOnlyMap } from "@/utils/map";
import { compose_apis } from "../compose_apis";
import type { ImmAPI, ApiIdMap, ApiGenFunction } from "../compose_apis";
import { gen_create_api_tests } from "./create";
import { gen_get_api_tests } from "./get";
import { gen_delete_api_tests } from "./delete";
import { gen_list_api_tests } from "./list";
import { gen_update_api_tests } from "./update";
import { api_test as custom_api_test } from "./custom";
import { module_attrs, invalid_attrs, filter_field, update_assertions } from "./attrs";
import { camelToSnake } from "@/utils/string";

const gen_api_tests = (requested_apis: string[], gen_ref_data: StringOnlyMap) =>
  compose_apis(
    [
      gen_create_api_tests,
      gen_get_api_tests,
      gen_delete_api_tests,
      gen_list_api_tests,
      gen_update_api_tests,
    ],
    custom_api_test,
    requested_apis,
    gen_ref_data,
  );

/** A tenant entity's tests run in an account */
const tenant_setup = (AppNameCamel: string) => `
  setup do
    ${AppNameCamel}.Repo.put_account_id(Ecto.UUID.generate())
    :ok
  end
`;

type TenantTestNames = { AppNameCamel: string; schema: string; one: string; many: string };

/** Uses the repo directly, so the tests hold whichever context functions the genfile asks for */
const tenant_tests = ({ AppNameCamel, schema, one, many }: TenantTestNames) => `
  test "another account sees no ${many}" do
    account_id = ${AppNameCamel}.Repo.get_account_id()
    ${one} = %${schema}{} |> ${schema}.changeset(@valid_attrs) |> ${AppNameCamel}.Repo.insert!()
    assert ${one}.account_id == account_id
    assert [_] = ${AppNameCamel}.Repo.all(${schema})

    ${AppNameCamel}.Repo.put_account_id(Ecto.UUID.generate())
    assert ${AppNameCamel}.Repo.all(${schema}) == []
    assert ${AppNameCamel}.Repo.get(${schema}, ${one}.id) == nil
  end

  test "${many} need an account" do
    ${AppNameCamel}.Repo.put_account_id(nil)
    refute ${schema}.changeset(%${schema}{}, @valid_attrs).valid?
    assert_raise ${AppNameCamel}.TenantRequiredError, fn -> ${AppNameCamel}.Repo.all(${schema}) end
  end
`;

const gen_phx_context_test = async (generator: ImmutableGenerator, typeDict: any) => {
  const { AppData, generate, name, tenant } = generator,
    { AppNameCamel, LibDir } = AppData,
    {
      singleSnake: genName,
      singleUpperCamel: genCamelName,
      pluralUpperCamel: _genPluralCamel,
      pluralSnake: genPluralSnake,
    } = name,
    { name: camelName, apiFunctions } = generate.context as ImmutableContext,
    contextTestPath = join(LibDir || "", `/test/`),
    snakeController = camelToSnake(camelName),
    fields = (typeDict?.Schema || typeDict?.ImmutableGlobal || typeDict?.DatabaseTable)?.ex || {},
    filter = filter_field(fields),
    dict: StringOnlyMap = {
      filterQuery: filter ? `%{"${filter.field}" => "${filter.value}"}` : "%{}",
      filterResult: filter ? `"${filter.field}" => "= ${filter.value}",` : "",
      updateAssertions: update_assertions(fields, `new_${genName}`),
      invalidAttrs: invalid_attrs(fields),
      camelName,
      genLowerSnake: genName || "",
      genUpperCamel: genCamelName || "",
      genLowerSnakePlural: genPluralSnake || "",
    },
    tenantNames = {
      AppNameCamel,
      schema: genCamelName || "",
      one: genName || "",
      many: genPluralSnake || "",
    },
    content = `
  defmodule ${AppNameCamel}.${camelName}Test do
  use ${AppNameCamel}.DataCase

  alias ${AppNameCamel}.${genCamelName}
  alias ${AppNameCamel}.${camelName}

${module_attrs(fields)}
  @fake_id "601d74e4-a8d3-4b6e-8365-eddb4c893327"
  @fake_attrs Map.put(@valid_attrs, :id, @fake_id)
${tenant ? tenant_setup(AppNameCamel) : ""}
${gen_api_tests(apiFunctions, dict)}
${tenant ? tenant_tests(tenantNames) : ""}
end
`;

  return generateFile(
    {
      dir: contextTestPath,
      filename: `${snakeController}_test.exs`,
      content,
    },
    "gen_phx_contex_test",
  );
};

export type { ImmAPI, ApiIdMap, ApiGenFunction };
export { gen_phx_context_test };
