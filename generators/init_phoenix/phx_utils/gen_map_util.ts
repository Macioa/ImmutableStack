/**
 * Writes the MapUtil Elixir module with small map helpers.
 *
 * @module generators/init_phoenix/phx_utils/gen_map_util
 * @example
 * ```ts
 * import { gen_map_util } from "@/generators/init_phoenix/phx_utils/gen_map_util";
 * gen_map_util(appData);
 * ```
 */
import { join } from "../../../utils/path";
import { generateFile } from "../../index";
import { AppData } from "../../../readers/get_app_data";

const gen_map_util = async ({ AppNameCamel, LibDir }: AppData) => {
  const utilsPath = join(LibDir || "", "/lib/utils"),
    content = `
defmodule ${AppNameCamel}.Utils.MapUtil do
  @moduledoc """
  Map helpers for params that may use atom or string keys.

  ## Examples

      ${AppNameCamel}.Utils.MapUtil.get(%{"id" => 1}, :id)
      # => 1
      ${AppNameCamel}.Utils.MapUtil.id_list_from([%{id: "a"}, "b"])
      # => ["a", "b"]
  """
  @doc "Gets an atom key, falling back to its string key, then default."
  def get(map, key, default \\\\ nil),
    do: Map.get(map, key, false) || Map.get(map, Atom.to_string(key), default)

  @doc "Turns a list of ids or maps with an id into a list of ids."
  def id_list_from(list) when is_list(list) do
    Enum.map(list, fn 
      s when is_binary(s) -> s; 
      m when is_map(m) -> get(m, :id);
    end)
  end

  @doc "Drops repeated ids from a list of maps, keeping the last entry for each id."
  def uniq_by_id(list) when is_list(list) do
    list |> Enum.reverse() |> Enum.uniq_by(&get(&1, :id)) |> Enum.reverse()
  end

  @doc "Puts value under key unless value is an empty map."
  def put_unless_empty(map, _key, value) when value == %{}, do: map
  def put_unless_empty(map, key, value), do: Map.put(map, key, value)
end
`;

  return generateFile({ dir: utilsPath, filename: "map.ex", content }, "gen_map_util");
};

export { gen_map_util };
