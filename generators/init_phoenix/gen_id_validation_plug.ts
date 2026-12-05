import { join } from "@/utils/path";
import { generateFile } from "@/generators/index";
import { AppData } from "@/readers/get_app_data";

const gen_id_validation_plug = async ({ AppNameCamel, AppNameSnake, LibDir }: AppData) => {
  // App code, not lib/mix: a component release copies all of lib/mix (mix tasks), and this
  // needs Plug, which a component without Phoenix (a worker) never has
  const // App code, not lib/mix: a component release copies all of lib/mix (mix tasks), and this
    // needs Plug, which a component without Phoenix (a worker) never has
    plug_path = join(LibDir, `/lib/${AppNameSnake}/plugs/`),
    content = `
defmodule ${AppNameCamel}.Plugs.ValidateBinaryId do
  import Plug.Conn
  alias Ecto.UUID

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

  def call(conn, opts) do
    with id when not is_nil(id) <- Map.get(conn.params, "id"),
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
end
`;

  return generateFile(
    {
      dir: plug_path,
      filename: "validate_uuid.ex",
      content,
    },
    "gen_id_validation_plug",
  );
};

export { gen_id_validation_plug };
