/**
 * Writes a Phoenix context module by combining the requested create, get, list, update, delete and custom APIs.
 *
 * @module generators/gen_phoenix/gen_phx_context/index
 * @example
 * ```ts
 * import { gen_phx_context } from "@/generators/gen_phoenix/gen_phx_context/index";
 * await gen_phx_context(generator, typeDict);
 * ```
 */
import { generateFile } from "@/generators/index";
import { ImmutableContext, ImmutableGenerator } from "@/commands/immutable_gen";
import { StringOnlyMap } from "@/utils/map";
import { compose_apis } from "./compose_apis";
import type { ImmAPI, ApiIdMap, ApiGenFunction } from "./compose_apis";
import { join } from "@/utils/path";
import { gen_create_apis } from "./create";
import { api as custom_api } from "./custom";
import { gen_delete_apis } from "./delete";
import { gen_get_apis } from "./get";
import { gen_list_apis } from "./list";
import { gen_update_apis } from "./update";
import { live_pubsub } from "./live";

const gen_apis = (requested_apis: string[], gen_ref_data: StringOnlyMap) =>
  compose_apis(
    [
      gen_create_apis,
      gen_delete_apis,
      gen_get_apis,
      gen_list_apis,
      gen_update_apis,
    ],
    custom_api,
    requested_apis,
    gen_ref_data,
  );

const gen_phx_context = async (generator: ImmutableGenerator, _typeDict: any) => {
  const { AppData, generate, name } = generator,
    { AppNameCamel, LibDir } = AppData,
    {
      singleSnake: genName,
      singleUpperCamel: genCamelName,
      pluralUpperCamel: genPluralCamel,
      pluralSnake: genPluralSnake,
    } = name,
    { name: camelName, apiFunctions } = generate.context as ImmutableContext,
    contextPath = join(LibDir, `/lib/`),
    snakeController = camelName
      .replace(/([a-z0-9]|(?=[A-Z]))([A-Z])/g, "$1_$2")
      .replace(/^_/, "")
      .toLowerCase(),
    dict: StringOnlyMap = {
      camelName: camelName || "",
      genName,
      context: camelName || "",
      pluralNameSnake: genPluralSnake || "",
      pluralNameCamel: genPluralCamel || "",
      AppNameCamel: AppNameCamel || "",
      genCamelName: genCamelName || "",
      live: generate.live ? "true" : "",
    },
    content = `
defmodule ${AppNameCamel}.${camelName} do
  @moduledoc """
  The ${camelName} context: create, get, list, update and delete ${genPluralSnake}, one or many.

  ## Examples

      ${AppNameCamel}.${camelName}.create_${genName}(%{})
      ${AppNameCamel}.${camelName}.list_${genPluralSnake}(%{"page" => 1})
      ${AppNameCamel}.${camelName}.get_${genName}(id)
  """

  import Ecto.Query, warn: false

  ${generator.target.Db.Main ? `alias ${generator.target.Db.Repo}` : `alias ${generator.target.Db.Repo}, as: Repo`}
  alias ${AppNameCamel}.Utils.DynamicQuery
  alias ${AppNameCamel}.Utils.Paginate
  alias ${AppNameCamel}.Utils.Chunk
  alias ${AppNameCamel}.Utils.MapUtil

  alias ${AppNameCamel}.${genCamelName}
${live_pubsub(dict)}
  ${gen_apis(apiFunctions, dict)}

  @doc """
  change_${genName}(${genPluralSnake}) when is_list ${genPluralSnake} -> Returns a list of \`%Ecto.Changeset{}\` for tracking ${genName} changes

  ## Examples
      iex> change_${genName}([{${genName}1, attrs1}, {${genName}2, attrs2}])
      %Ecto.Changeset{data: [%${genCamelName}{}, %${genCamelName}{}]}

  change_${genName}(%${genCamelName}{} = ${genName}, attrs \\\\ %{}) -> Returns \`%Ecto.Changeset{}\` for tracking ${genName} changes.

  ## Examples
      iex> change_${genName}(${genName})
      %Ecto.Changeset{data: %${genCamelName}{}}

  """
  def change_${genName}(attrs \\\\ %{})
  def change_${genName}(attrs) when is_map(attrs), do: change_${genName}(%${genCamelName}{}, attrs)

  def change_${genName}(${genPluralSnake}) when is_list(${genPluralSnake}),
    do:
      Enum.map(${genPluralSnake}, fn
        {${genName}, attr} -> change_${genName}(${genName}, attr)
        attr when is_map(attr) -> change_${genName}(attr)
      end)

  def change_${genName}(%${genCamelName}{} = ${genName}, attrs), do: ${genCamelName}.changeset(${genName}, attrs)
end
`;

  return generateFile(
    {
      dir: contextPath,
      filename: `${snakeController}.ex`,
      content,
    },
    "gen_phx_context",
  );
};

export { gen_phx_context };
export type { ApiGenFunction, ApiIdMap, ImmAPI };
