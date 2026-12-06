import { join } from "@/utils/path";
import { ImmutableGenerator, ImmutableContext } from "@/commands/immutable_gen";
import { generateFile } from "@/generators/index";
import { StringOnlyMap } from "@/utils/map";
import { gen_create_api_tests } from "./create";
import { gen_get_api_tests } from "./get";
import { gen_delete_api_tests } from "./delete";
import { gen_list_api_tests } from "./list";
import { gen_update_api_tests } from "./update";
import { api_test as custom_api_test } from "./custom";
import { log } from "@/utils/logger";
import { module_attrs, filter_field, update_assertions } from "./attrs";
import { mark, CommentType } from "@/repair";

const gen_api_tests = (requested_apis: string[], gen_ref_data: StringOnlyMap) => {
  log({ level: 7 }, "Requested Apis: ", requested_apis);
  const gen_apis: ApiGenFunction[] = [
      gen_create_api_tests,
      gen_get_api_tests,
      gen_delete_api_tests,
      gen_list_api_tests,
      gen_update_api_tests,
    ],
    { computed, remaining_apis } = gen_apis.reduce(
      (acc, apiFn) => {
        log({ level: 8 }, "APIFN REDUCER", acc, apiFn);
        const { computed, remaining_apis } = acc,
          _loggedCom = log({ level: 8 }, "APIFN COM", computed),
          _loggedRem = log({ level: 8 }, "APIFN REM", remaining_apis),
          _loggedRes = log({ level: 8 }, "APIFN RES", apiFn(remaining_apis, gen_ref_data)),
          { result, remaining_apis: new_remaining } = apiFn(remaining_apis, gen_ref_data);
        return {
          computed:
            computed +
            mark(
              { str: result, entity: gen_ref_data.genCamelName, type: "CONTEXT" },
              "EX" as CommentType,
            ),
          remaining_apis: new_remaining,
        };
      },
      { computed: "", remaining_apis: requested_apis },
    ),
    custom_apis = remaining_apis
      .map((api) => custom_api_test.fn({ header: api }))
      .map((api) =>
        mark({ str: api, entity: gen_ref_data.genCamelName, type: "CONTEXT" }, "EX" as CommentType),
      )
      .join("\n");
  log({ level: 7 }, "Computed Apis: ", computed);
  return computed + "\n" + custom_apis;
};

const gen_phx_context_test = async (generator: ImmutableGenerator, typeDict: any) => {
  const { AppData, generate, name } = generator,
    { AppNameCamel, LibDir } = AppData,
    {
      singleSnake: genName,
      singleUpperCamel: genCamelName,
      pluralUpperCamel: _genPluralCamel,
      pluralSnake: genPluralSnake,
    } = name,
    { name: camelName, apiFunctions } = generate.context as ImmutableContext,
    contextTestPath = join(LibDir || "", `/test/`),
    snakeController = camelName
      .replace(/([a-z0-9]|(?=[A-Z]))([A-Z])/g, "$1_$2")
      .replace(/^_/, "")
      .toLowerCase(),
    fields = (typeDict?.Schema || typeDict?.ImmutableGlobal || typeDict?.DatabaseTable)?.ex || {},
    filter = filter_field(fields),
    dict: StringOnlyMap = {
      filterQuery: filter ? `%{"${filter.field}" => "${filter.value}"}` : "%{}",
      filterResult: filter ? `"${filter.field}" => "= ${filter.value}",` : "",
      updateAssertions: update_assertions(fields, `new_${genName}`),
      camelName,
      genLowerSnake: genName || "",
      genUpperCamel: genCamelName || "",
      genLowerSnakePlural: genPluralSnake || "",
    },
    content = `
  defmodule ${AppNameCamel}.${camelName}Test do
  use ${AppNameCamel}.DataCase

  alias ${AppNameCamel}.${genCamelName}
  alias ${AppNameCamel}.${camelName}

${module_attrs(fields)}
  @fake_id "601d74e4-a8d3-4b6e-8365-eddb4c893327"
  @fake_attrs Map.put(@valid_attrs, :id, @fake_id)

${gen_api_tests(apiFunctions, dict)}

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

interface ImmAPI {
  id?: string;
  fn: (args: StringOnlyMap) => string;
  header: (args: StringOnlyMap) => string;
}

interface ApiIdMap {
  [key: string]: (dict: StringOnlyMap) => string;
}

interface ApiGenFunction {
  (
    api_list: string[],
    dict: StringOnlyMap,
  ): {
    result: string;
    remaining_apis: string[];
  };
}
export type { ImmAPI, ApiIdMap, ApiGenFunction };
export { gen_phx_context_test };
