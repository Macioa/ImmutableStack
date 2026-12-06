/**
 * Writes the web app's Swagger pieces: the ApiSpec module (what is merged over the inferred spec,
 * e.g. auth's security schemes) and the `mix swagger.update` task, which infers an OpenAPI spec
 * from the router with PhoenixSpec and writes priv/static/openapi.json for OpenApiSpex's Swagger UI.
 *
 * @module generators/init_phoenix/gen_swagger
 * @example
 * ```ts
 * import { gen_swagger } from "@/generators/init_phoenix/gen_swagger";
 * await gen_swagger(appData, "web");
 * ```
 */
import { join } from "../../utils/path";
import { generateFile } from "..";
import { AppData } from "../../readers/get_app_data";

const webDirOf = ({ AppDir, AppNameSnake }: AppData, webName: string) =>
  join(AppDir, `${AppNameSnake}_${webName}`);

const gen_api_spec = async (appData: AppData, webName: string = "web") => {
  const { AppNameCamel, AppNameSnake } = appData,
    content = `defmodule ${AppNameCamel}Web.ApiSpec do
  @moduledoc """
  What \`mix swagger.update\` merges over the spec PhoenixSpec infers from the router: the server
  and, once auth is added, its security schemes. Swagger UI serves the result at /dev/swaggerui.

  ## Examples

      iex> ${AppNameCamel}Web.ApiSpec.overrides() |> Map.has_key?(:servers)
      true
  """

  @doc "Deep-merged over the generated spec."
  def overrides do
    %{
      servers: [%{url: "/"}]
    }
  end
end
`;

  return generateFile(
    {
      dir: join(webDirOf(appData, webName), "lib", `${AppNameSnake}_web`),
      filename: "api_spec.ex",
      content,
    },
    "gen_api_spec",
  );
};

const gen_swagger_task = async (appData: AppData, webName: string = "web") => {
  const { AppNameCamel } = appData,
    content = `defmodule Mix.Tasks.Swagger.Update do
  @shortdoc "Regenerates the web app's OpenAPI spec for Swagger UI"
  @moduledoc """
  Infers an OpenAPI 3.1 spec of the /api routes from ${AppNameCamel}Web.Router, its JSON views and Ecto schemas
  (PhoenixSpec), deep-merges \`${AppNameCamel}Web.ApiSpec.overrides/0\` over it and writes
  \`priv/static/openapi.json\`, which Swagger UI (OpenApiSpex) serves at /dev/swaggerui.

  ## Examples

      mix swagger.update
  """
  use Mix.Task

  @web_root Path.expand("../../..", __DIR__)
  @output Path.join(@web_root, "priv/static/openapi.json")

  @impl Mix.Task
  def run(_args) do
    Mix.Task.run("compile")

    spec =
      [router: ${AppNameCamel}Web.Router, title: "${AppNameCamel} API", version: "1.0.0"]
      |> PhoenixSpec.OpenAPI.generate()
      |> Map.update!(:paths, &api_paths/1)
      |> Map.update!(:paths, &with_auth_tags/1)
      |> deep_merge(${AppNameCamel}Web.ApiSpec.overrides())

    File.mkdir_p!(Path.dirname(@output))
    File.write!(@output, Jason.encode_to_iodata!(spec, pretty: true))
    Mix.shell().info("Swagger: wrote #{Path.relative_to_cwd(@output)} (#{map_size(spec.paths)} paths)")
  end

  # Swagger documents the JSON API, not the pages the web app serves
  defp api_paths(paths), do: Map.filter(paths, fn {path, _ops} -> String.starts_with?(path, "/api") end)

  # Controllers generated with auth_tags export __auth_tags__/0: their operations list the
  # tags as OAuth2 scopes and say which access the route needs
  defp with_auth_tags(paths) do
    tagged =
      for %{path: path, verb: verb, plug: plug} <- ${AppNameCamel}Web.Router.__routes__(),
          Code.ensure_loaded?(plug) and function_exported?(plug, :__auth_tags__, 0),
          into: %{},
          do: {{String.replace(path, ~r{:[^/]+}, &("{" <> String.trim_leading(&1, ":") <> "}")), to_string(verb)}, plug.__auth_tags__()}

    Map.new(paths, fn {path, ops} ->
      {path, Map.new(ops, fn {verb, op} -> {verb, tag_operation(op, tagged[{to_string(path), to_string(verb)}])} end)}
    end)
  end

  defp tag_operation(op, nil), do: op

  defp tag_operation(op, tags) do
    access = "Requires access: " <> Enum.join(tags, ", ")

    op
    |> Map.put(:security, [%{"auth" => tags}])
    |> Map.update(:description, access, &(&1 <> ". " <> access))
  end

  defp deep_merge(left, right) when is_map(left) and is_map(right),
    do: Map.merge(left, right, fn _key, l, r -> deep_merge(l, r) end)

  defp deep_merge(_left, right), do: right
end
`;

  return generateFile(
    {
      dir: join(webDirOf(appData, webName), "lib", "mix", "tasks"),
      filename: "swagger.update.ex",
      content,
    },
    "gen_swagger_task",
  );
};

const gen_swagger = async (appData: AppData, webName: string = "web") =>
  Promise.all([gen_api_spec(appData, webName), gen_swagger_task(appData, webName)]);

export { gen_swagger, gen_api_spec, gen_swagger_task };
