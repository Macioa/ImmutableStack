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
 * Error bodies come from the core app's ErrorBody.
 */
const fallback_controller_content = (
  WebModule: string,
  { AppNameCamel: _AppNameCamel, html = true }: { AppNameCamel: string; html?: boolean },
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

  alias ImmSpecNSwag.ImmErrorBody, as: ErrorBody

  @typedoc "The error results a controller action hands to this fallback."
  @type result ::
          {:error, Changeset.t()}
          | {:error, [], [Changeset.t()]}
          | {:error, :not_found}
          | {:error, Plug.Conn.status(), atom()}
          | {:error, String.t()}

  @doc "Turns a controller's error result (changeset, not found, status atom or plug error) into a JSON error response."
  @spec call(Plug.Conn.t(), result()) :: Plug.Conn.t()
  def call(conn, {:error, %Ecto.Changeset{} = changeset}) do
    conn
    |> put_status(:unprocessable_entity)
    |> json(ErrorBody.changeset(changeset))
  end

  def call(conn, {:error, [], failed_changesets}) when is_list(failed_changesets) do
    conn
    |> put_status(:unprocessable_entity)
    |> json(ErrorBody.changesets(failed_changesets))
  end

  def call(conn, {:error, :not_found}) do
    conn
    |> put_status(:not_found)
    |> put_view(${views})
    |> render(:"404")
  end

  def call(conn, {:error, message}) when is_binary(message) do
    conn
    |> put_status(:bad_request)
    |> json(ErrorBody.error(message))
  end

  def call(conn, {:error, status, error}) when is_atom(error) do
    conn
    |> put_status(status)
    |> json(ErrorBody.error(Atom.to_string(error)))
  end

  @doc "Answers a plug error (status and message set by a plug in conn.private) as a JSON error."
  @spec call(Plug.Conn.t()) :: Plug.Conn.t()
  def call(%Plug.Conn{private: %{plug_error: %{status: status, message: message}}} = conn) do
    conn
    |> put_status(status)
    |> json(ErrorBody.error(message))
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
${fallback_controller_content(`${AppNameCamel}Web`, { AppNameCamel })}`,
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
