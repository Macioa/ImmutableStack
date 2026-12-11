/**
 * Writes the ValidateBinaryId plug, which rejects requests whose id params are not valid binary ids.
 *
 * @module generators/init_phoenix/gen_id_validation_plug
 * @example
 * ```ts
 * import { gen_id_validation_plug } from "@/generators/init_phoenix/gen_id_validation_plug";
 * await gen_id_validation_plug(appData);
 * ```
 */
import { join } from "@/utils/path";
import { generateFile } from "@/generators/index";
import { AppData } from "@/readers/get_app_data";

const gen_id_validation_plug = async ({ AppNameCamel, AppNameSnake, LibDir }: AppData) => {
  const appPlugPathOutsideLibMixSinceWorkerReleasesLackPlug = join(
      LibDir,
      `/lib/${AppNameSnake}/plugs/`,
    ),
    content = `
defmodule ${AppNameCamel}.Plugs.ValidateBinaryId do
  @moduledoc """
  Plug that answers 400 through the fallback controller when the request's "id" param is not a
  UUID. Requires a :fallback controller.

  ## Examples

      plug(${AppNameCamel}.Plugs.ValidateBinaryId, fallback: ${AppNameCamel}Web.FallbackController)

  A batch body (a JSON list) carries no id.
  """
  import Plug.Conn
  alias Ecto.UUID

  @doc "Checks that opts name a loaded :fallback controller; returns opts or an error tuple."
  def init(opts) do
    case Keyword.get(opts, :fallback) do
      nil ->
        {:error, :validate_requires_fallback_controller}
      controller ->
        case Code.ensure_loaded?(controller) do
          true -> opts
          _ -> {:error, :validate_fallback_controller_not_loaded}
        end
    end
  end

  @doc "Passes the conn on when its id param is absent or a valid UUID, else hands it to the fallback controller."
  def call(conn, opts) do
    with id when not is_nil(id) <- id_param(conn.params),
         {:ok, _} <- UUID.cast(id) do
      conn
    else
      nil -> conn
      _ ->
        controller = Keyword.get(opts, :fallback, ${AppNameCamel}Web.FallbackController)

        conn
        |> put_private(:plug_error, %{
          status: :bad_request,
          message: "Unable to cast id as UUID"
        })
        |> controller.call
    end
  end

  defp id_param(%{"id" => id}), do: id
  defp id_param(_params), do: nil
end
`;

  return generateFile(
    {
      dir: appPlugPathOutsideLibMixSinceWorkerReleasesLackPlug,
      filename: "validate_uuid.ex",
      content,
    },
    "gen_id_validation_plug",
  );
};

export { gen_id_validation_plug };
