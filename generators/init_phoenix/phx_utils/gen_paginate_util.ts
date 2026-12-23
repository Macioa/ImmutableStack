/**
 * Writes the PaginateUtil Elixir module for paginated Ecto queries.
 *
 * @module generators/init_phoenix/phx_utils/gen_paginate_util
 * @example
 * ```ts
 * import { gen_paginate_util } from "@/generators/init_phoenix/phx_utils/gen_paginate_util";
 * gen_paginate_util(appData);
 * ```
 */
import { join } from "../../../utils/path";
import { generateFile } from "../../index";
import { AppData } from "../../../readers/get_app_data";

const gen_paginate_util = async ({ AppNameCamel, LibDir }: AppData) => {
  const utilsPath = join(LibDir || "", "/lib/utils"),
    content = `
defmodule ${AppNameCamel}.Utils.Paginate do
  @moduledoc """
  Pagination through Scrivener: runs a query a page at a time and returns the entries with the
  page details.

  ## Examples

      {:ok, posts, page} = ${AppNameCamel}.Utils.Paginate.apply(Post, Repo, %{page: 2, page_size: 20})
  """
  @doc """
  Utility functions for pagination with Scriniver Lib.
  """

  def apply(query, repo, pagination_options \\\\ %{}) do
    page = repo.paginate(query, default(pagination_options))
    res = page |> Map.get(:entries)
    params = Map.drop(page, [:entries])

    {:ok, res, Map.from_struct(params)}
  end

  @doc "Merges opts over the defaults: page 1, page_size 100, max_page_size 1000."
  def default(opts) do
    %{
      page: 1,
      page_size: 100,
      max_page_size: 1000
    }
    |> Map.merge(opts)
  end

  @doc "Splits params into {other params, paging/filter/select/sort params}."
  def split_page_opts(opts), do: {Map.drop(opts, page_opts()), Map.take(opts, page_opts())}

  @doc "The param names split_page_opts/1 takes out of the others."
  def page_opts, do: ["page", "page_size", "max_page_size", "filter", "select", "sort"]

  @doc "The paging params a list route documents, with their JSON Schemas."
  def page_params do
    %{page: page, page_size: size, max_page_size: max} = default(%{})

    [
      {"page", %{type: "integer", minimum: 1, default: page}},
      {"page_size", %{type: "integer", minimum: 1, maximum: max, default: size}}
    ]
  end
end
`;

  return generateFile({ dir: utilsPath, filename: "paginate.ex", content }, "gen_paginate_util");
};

export { gen_paginate_util };
