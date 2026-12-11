/**
 * Writes the web app's FallbackController, which turns error tuples into HTTP responses.
 *
 * @module generators/init_phoenix/gen_fallback_controller
 * @example
 * ```ts
 * import { gen_fallback_controller } from "@/generators/init_phoenix/gen_fallback_controller";
 * await gen_fallback_controller(appData, "web");
 * ```
 */
import { join } from "../../utils/path";
import { AppData } from "../../readers/get_app_data";
import { CommentType, mark } from "@/utils/mark";
import { generateFile } from "../index";

/**
 * A web app's FallbackController: the main web app (MyAppWeb, with ErrorHTML) or an add_api app (BillingWeb, JSON only).
 * Generated controllers and JSON views rely on its error_transform/1.
 */
const fallback_controller_content = (
  WebModule: string,
  { html = true }: { html?: boolean } = {},
) => {
  const views = html
    ? `html: ${WebModule}.ErrorHTML, json: ${WebModule}.ErrorJSON`
    : `json: ${WebModule}.ErrorJSON`;
  return `defmodule ${WebModule}.FallbackController do
  @moduledoc """
  Translates controller action results into valid \`Plug.Conn\` responses.

  See \`Phoenix.Controller.action_fallback/1\` for more details.

  ## Examples

      action_fallback(${WebModule}.FallbackController)

  One clause handles changeset errors returned by Ecto's insert/update/delete; another shows how
  to handle resources that cannot be found.
  """
  use ${WebModule}, :controller

  alias Ecto.Changeset

  @doc "Turns a controller's error result (changeset, not found, status atom or plug error) into a JSON error response."
  def call(conn, {:error, %Ecto.Changeset{} = changeset}) do
    conn
    |> put_status(:unprocessable_entity)
    |> json(error_transform(changeset))
  end

  def call(conn, {:error, [], failed_changesets}) when is_list(failed_changesets) do
    conn
    |> put_status(:unprocessable_entity)
    |> json(%{errors: error_transform(failed_changesets)})
  end

  def call(conn, {:error, :not_found}) do
    conn
    |> put_status(:not_found)
    |> put_view(${views})
    |> render(:"404")
  end

  def call(conn, {:error, status, error}) when is_atom(error) do
    conn
    |> put_status(status)
    |> json(%{error: Atom.to_string(error)})
  end

  @doc "Answers a plug error (status and message set by a plug in conn.private) as a JSON error."
  def call(%Plug.Conn{private: %{plug_error: %{status: status, message: message}}} = conn) do
    conn
    |> put_status(status)
    |> json(%{error: message})
  end

  @doc "Maps a changeset, or a list of them, to its changes plus an errors map of field => reason."
  def error_transform(changesets) when is_list(changesets),
    do: changesets |> Enum.map(&error_transform/1)

  def error_transform(%Changeset{} = cs) do
    errors =
      Enum.reduce(cs.errors, %{}, fn {key, {reason, _}}, acc -> Map.put(acc, key, reason) end)

    Map.put(cs.changes, :errors, errors)
  end
end
`;
};

const gen_fallback_controller = async (
  { AppDir, AppNameCamel, AppNameSnake }: AppData,
  webName: string = "web",
) => {
  const WebDir = join(AppDir, `${AppNameSnake}_${webName}`),
    fallbackControllerPath = join(WebDir || ".", `lib/${AppNameSnake}_web/controllers`),
    contentInit = `
${fallback_controller_content(`${AppNameCamel}Web`)}`,
    content = mark({ str: contentInit, type: "FALLBACK_CONTROLLER" }, "EX" as CommentType);

  return generateFile(
    {
      dir: fallbackControllerPath,
      filename: "fallback_controller.ex",
      content,
    },
    "gen_fallback_controller",
  );
};

export { fallback_controller_content, gen_fallback_controller };
