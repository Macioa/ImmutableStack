/**
 * Writes the JSON view handler for a generated controller, with a @type for each body it renders.
 *
 * @module generators/gen_phoenix/gen_phx_controller/gen_json_handler
 * @example
 * ```ts
 * import { gen_json_handler } from "@/generators/gen_phoenix/gen_phx_controller/gen_json_handler";
 * await gen_json_handler(generator, typeDict);
 * ```
 */
import { join } from "@/utils/path";
import { ImmutableGenerator, GenTypes } from "@/commands/immutable_gen";
import { generateFile } from "@/generators/index";
import {
  schema_options,
  spec_type,
} from "@/generators/gen_phoenix/phx_gen_schema";
import { CommentType, mark } from "@/utils/mark";

const gen_json_handler = async (
  generator: ImmutableGenerator,
  typeDict: GenTypes,
) => {
  const { target, generate, name, AppData } = generator,
    { AppNameCamel, UmbrellaDir } = AppData,
    { WebDir, WebLib, WebModule } = target,
    { http_controller, live, schema } = generate,
    { singleUpperCamel, pluralSnake, singleSnake } = name,
    { ImmutableGlobal, Schema } = typeDict,
    jsonHandlerPath = join(WebDir || ".", `lib/${WebLib}/controllers`),
    typeSource = (ImmutableGlobal || Schema)?.ex || {},
    idType = spec_type(
      schema_options(UmbrellaDir, WebLib).binaryId ? "binary_id" : "id",
    ),
    payloadTypes = [
      `id: ${idType} | nil`,
      ...Object.keys(typeSource).map(
        (key) => `${key}: ${spec_type(String(typeSource[key]))} | nil`,
      ),
    ].join(",\n          "),
    renderKeys = Object.keys(typeSource)
      .map((key) => `${key}: Map.get(${singleSnake}, :${key})`)
      .join(",\n      "),
    schemaAlias = schema ? `\n  alias ${AppNameCamel}.${schema}` : "",
    entityType = schema ? `${schema}.t() | map()` : "map()",
    contentInit = `
defmodule ${WebModule}.${singleUpperCamel}JSON do
  @moduledoc """
  Renders ${pluralSnake} for the ${singleUpperCamel} JSON controller.

  ## Examples

      ${WebModule}.${singleUpperCamel}JSON.show(%{${singleSnake}: ${singleSnake}, query_data: %{}})
  """
  alias ${AppNameCamel}.Utils.ErrorBody
  alias ${AppNameCamel}.Utils.MapUtil${schemaAlias}

  @type ${singleSnake}_payload :: %{
          ${payloadTypes}
        }

  @type query :: map()

  @type show_response ::
          %{required(:data) => ${singleSnake}_payload(), optional(:query) => query()}
          | %{
              required(:data) => [${singleSnake}_payload()],
              required(:count) => non_neg_integer(),
              optional(:query) => query()
            }
          | count_response()

  @type count_response :: %{success_count: non_neg_integer(), fail_count: non_neg_integer()}

  @type partial_response ::
          %{
            required(:success_count) => non_neg_integer(),
            required(:fail_count) => non_neg_integer(),
            required(:data) => [${singleSnake}_payload()],
            required(:failed) => [ErrorBody.changeset_error()],
            optional(:query) => query()
          }
          | count_response()

  @doc """
  Renders a ${singleSnake} or list of ${pluralSnake}.

  ## Examples
      iex> render(conn, :show, ${pluralSnake}: ${pluralSnake})
      {:ok, %{data: [%${singleUpperCamel}{}]}

      iex> render(conn, :show, ${singleSnake}: ${singleSnake})
      {:ok, %{data: %${singleUpperCamel}{}}}
  """
  @spec show(map()) :: show_response()
  def show(%{${pluralSnake}: ${pluralSnake}, query_data: q}) when is_list(${pluralSnake}) do
    %{}
    |> MapUtil.put_unless_empty(:query, q)
    |> Map.merge(%{data: transform(${pluralSnake}), count: length(${pluralSnake})})
  end

  def show(%{${singleSnake}: ${singleSnake}, query_data: q}) do
    %{}
    |> MapUtil.put_unless_empty(:query, q)
    |> Map.put(:data, transform(${singleSnake}))
  end

  def show(%{count: c}), do: %{success_count: c, fail_count: 0}

  def show(params), do: Map.merge(%{query_data: %{}}, params) |> show

  @doc """
  Renders ${pluralSnake} from batch operations

  ## Examples
      iex> render(conn, :show_partial, succeeded: ${singleSnake}_maps, failed: ${singleSnake}_changesets)
      {:partial_success, [%${singleUpperCamel}{}], [%Changeset{}]}
  """
  @spec show_partial(map()) :: partial_response()
  def show_partial(params \\\\ %{query_data: %{}, succeeded: [], failed: []})

  def show_partial(%{succeeded: succeeded_${pluralSnake}, failed: failed_changesets, query_data: q})
      when is_list(succeeded_${pluralSnake}) and is_list(failed_changesets) do
    %{}
    |> MapUtil.put_unless_empty(:query, q)
    |> Map.merge(%{
      success_count: length(succeeded_${pluralSnake}),
      fail_count: length(failed_changesets),
      data: transform(succeeded_${pluralSnake}),
      failed: Enum.map(failed_changesets, &ErrorBody.changeset/1)
    })
  end

  def show_partial(%{success_count: s_count, fail_count: f_count}), do: %{success_count: s_count, fail_count: f_count}

  @doc """
  The JSON for ${pluralSnake}: what the API renders and the live stream sends.
  """
  @spec transform([${entityType}]) :: [${singleSnake}_payload()]
  @spec transform(${entityType}) :: ${singleSnake}_payload()
  def transform(${pluralSnake}) when is_list(${pluralSnake}), do: Enum.map(${pluralSnake}, &transform/1)

  def transform(${singleSnake}) when is_map(${singleSnake}) do
    %{
      id: Map.get(${singleSnake}, :id),
      ${renderKeys}
    }
  end
end
`,
    content = mark(
      { str: contentInit, type: "JSON_HANDLER", entity: singleSnake },
      "EX" as CommentType,
    );

  return http_controller || live
    ? generateFile(
        {
          dir: jsonHandlerPath,
          filename: `${singleSnake}_json.ex`,
          content,
        },
        "gen_json_handler",
      )
    : null;
};

export { gen_json_handler };
