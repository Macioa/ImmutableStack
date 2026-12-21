/**
 * Writes the DynamicQueryUtil Elixir module, which builds Ecto queries from filter params.
 *
 * @module generators/init_phoenix/phx_utils/gen_dynamic_query_util
 * @example
 * ```ts
 * import { gen_dynamic_query_util } from "@/generators/init_phoenix/phx_utils/gen_dynamic_query_util";
 * gen_dynamic_query_util(appData);
 * ```
 */
import { join } from "../../../utils/path";
import { generateFile } from "../../index";
import { AppData } from "../../../readers/get_app_data";

const gen_dynamic_query_util = async ({ AppNameCamel, LibDir }: AppData) => {
  const utilsPath = join(LibDir || "", "/lib/utils"),
    content = `
defmodule ${AppNameCamel}.Utils.DynamicQuery do
  import Ecto.Query
  @moduledoc """
  A utility module for building dynamic queries based on controller level restful query params.
  Pass the params and schema to by_schema to convert the restful query to a database query.

  ## Examples

      query = ${AppNameCamel}.Utils.DynamicQuery.by_schema(%{"title" => "hello"}, Post)
      Repo.all(query)

  Each param's type is checked against the schema's field types, and its value parsed to the
  expected type, before its where clause is built.
  """

  @doc """
  Given a map of controller level restful query params and a schema module,
      cast controller parameters to schema types for dynamic Ecto query construction.
  """
  def by_schema(controller_params, schema_module) do
    field_types = get_schema_field_types(schema_module)

    case validate_params(controller_params, field_types) do
      {:ok, parsed_params} ->
        query = Enum.reduce(parsed_params, from(s in schema_module), &apply_filter/2)

        opts =
          Enum.reduce(parsed_params, %{}, fn {key, op, value}, acc ->
            Map.put(acc, key, "#{op} #{value}")
          end)

        {:ok, query, opts}

      error_forward ->
        error_forward
    end
  end

  @doc """
  Given a schema module, return a map of field names to their types.
  """
  def get_schema_field_types(schema_module) when is_atom(schema_module) do
    schema_module.__schema__(:fields)
    |> Enum.map(fn field ->
      {field, schema_module.__schema__(:type, field)}
    end)
    |> Enum.into(%{})
  end

  @doc """
  Given controller level params and designated field types, validate the mathmatical operator and return a list of parsed params.
  """
  def validate_params(params, field_types) do
    Enum.reduce_while(params, {:ok, []}, fn {key, value}, {:ok, acc} ->
      case parse_param(key, value, field_types) do
        {:ok, parsed_param} -> {:cont, {:ok, [parsed_param | acc]}}
        {:error, message} -> {:halt, {:error, message}}
      end
    end)
  end

  @doc """
  Build query with parsed params.
  """
  def apply_filter({field, operator, value}, query) do
    field_atom = String.to_existing_atom(field)

    dynamic_clause =
      case operator do
        "<" -> dynamic([u], field(u, ^field_atom) < ^value)
        ">" -> dynamic([u], field(u, ^field_atom) > ^value)
        "<=" -> dynamic([u], field(u, ^field_atom) <= ^value)
        ">=" -> dynamic([u], field(u, ^field_atom) >= ^value)
        "=" -> dynamic([u], field(u, ^field_atom) == ^value)
        _ -> raise "Invalid operator: #{operator}"
      end

    where(query, ^dynamic_clause)
  end

  defp parse_param(key, value, field_types) do
    reg =
      ~r/(?<key>[_a-zA-z0-9]+)(?<operator>[ =<>])(?<value>.*)/
      |> Regex.named_captures(key)

    case reg do
      nil ->
        validate_param_type(key, "=", value, field_types)

      %{"key" => k, "operator" => o, "value" => v} ->
        validate_param_type(k, o, v, field_types)
    end
  end

  defp validate_param_type(key, operator, value, field_types) do
    expected_type = Enum.find_value(field_types, fn {name, type} -> Atom.to_string(name) == key && type end)

    case {expected_type, filterable?(expected_type) && parse_value(value, expected_type)} do
      {nil, _} -> {:error, "Unknown field #{key}"}
      {_, false} -> {:error, "#{key} cannot be filtered"}
      {_, :error} -> {:error, "Invalid value for #{key}. Expected a #{inspect(expected_type)}."}
      {_, parsed_value} -> {:ok, {key, operator, parsed_value}}
    end
  end

  defp filterable?(nil), do: false
  defp filterable?({:array, _}), do: false
  defp filterable?(:map), do: false
  defp filterable?(_type), do: true

  defp parse_value(value, :integer) do
    case Integer.parse(value) do
      {v, ""} -> v
      _ -> :error
    end
  end

  defp parse_value(value, :string), do: value

  defp parse_value(value, type) do
    case Ecto.Type.cast(type, value) do
      {:ok, parsed} -> parsed
      _ -> :error
    end
  end
end

defmodule ${AppNameCamel}.Plugs.ListAsJSON do
  @moduledoc """
  A plug for controllers that allows lists to be sent as top-level JSON arrays
  without needing to wrap them in an object. It detects the "_json" param and
  elevates it to the top level.

  ## Examples

      plug(${AppNameCamel}.Plugs.ListAsJSON)
  """

  @doc "Returns the options unchanged."
  def init(options), do: options

  @doc "Replaces the params with a top-level JSON array sent as _json; other conns pass through."
  def call(%Plug.Conn{params: %{"_json" => json_data}} = conn, _opts) do
    %{conn | params: json_data}
  end

  def call(conn, _opts), do: conn
end
`;

  return generateFile(
    {
      dir: utilsPath,
      filename: "dynamic_query.ex",
      content,
    },
    "gen_dynamic_query_util",
  );
};

export { gen_dynamic_query_util };
