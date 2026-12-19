/**
 * Writes the shared utils auth uses: env parsing, the client's remote IP and expiry checks.
 *
 * @module generators/add_auth/add_auth_utils
 * @example
 * ```ts
 * import { add_auth_utils } from "@/generators/add_auth/add_auth_utils";
 * await add_auth_utils(apiAppData);
 * ```
 */
import { join } from "@/utils/path";
import { generateFiles } from "..";
import { ApiAppData } from "../add_api";
import { gen_env_utils } from "../init_phoenix/gen_env_utils";

const expiry = ({ AppNameCamel }: ApiAppData) => `defmodule ${AppNameCamel}.Utils.Expiry do
  @moduledoc """
  Limits a query to rows whose optional expires_at has not passed. A row without one never expires.

  ## Examples

      UserAccess |> ${AppNameCamel}.Utils.Expiry.unexpired() |> Repo.all()
  """
  import Ecto.Query

  @doc "Keeps the rows of the query's main table that have not expired."
  def unexpired(query) do
    now = DateTime.utc_now() |> DateTime.truncate(:second)
    where(query, [row], is_nil(row.expires_at) or row.expires_at > ^now)
  end
end
`;

/** Writes every file of this part of auth */
const add_auth_utils = (appData: ApiAppData) =>
  Promise.all([
    gen_env_utils(appData),
    generateFiles(
      [[join(appData.LibDir, "lib/utils"), "expiry.ex", expiry(appData)]],
      "add_auth_utils",
    ),
  ]).then((files) => files.flat());

export { add_auth_utils };
