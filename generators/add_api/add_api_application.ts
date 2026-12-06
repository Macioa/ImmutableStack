/**
 * Writes the API app's OTP application module, which starts its telemetry, PubSub and endpoint.
 *
 * @module generators/add_api/add_api_application
 * @example
 * ```ts
 * import { add_api_application } from "@/generators/add_api/add_api_application";
 * add_api_application(apiAppData);
 * ```
 */
import { join } from "../../utils/path";
import { generateFile } from "..";
import { ApiAppData } from "./add_api_endpoint";

const add_api_application = async ({
  AppDir,
  AppNameSnake,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) => {
  const filename = "application.ex",
    apiAppName = `${AppNameSnake}_${ApiNameSnake}`,
    dir = join(AppDir || "", `${apiAppName}/lib/${AppNameSnake}_${ApiNameSnake}`),
    content = `defmodule ${ApiNameCamel}.Application do
  @moduledoc """
  Starts the API app: its telemetry and endpoint.

  ## Examples

      # Started by OTP from the API app's mix.exs (mod: {${ApiNameCamel}.Application, []})
      Supervisor.which_children(${ApiNameCamel}.Supervisor)
  """

  use Application

  @impl true
  def start(_type, _args) do
    children =
      [
        ${ApiNameCamel}.Telemetry,

        ${ApiNameCamel}.Endpoint
      ]
      |> Enum.filter(&(&1 != nil))

    opts = [strategy: :one_for_one, name: ${ApiNameCamel}.Supervisor]
    Supervisor.start_link(children, opts)
  end

  @impl true
  def config_change(changed, _new, removed) do
    ${ApiNameCamel}.Endpoint.config_change(changed, removed)
    :ok
  end
end`;

  return generateFile({ filename, dir, content }, "add_api_application");
};

export { add_api_application };
