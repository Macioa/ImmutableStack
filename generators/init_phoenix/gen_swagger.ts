/**
 * Writes Swagger for every Phoenix app: the core app's Swagger module (its flags), the plug that
 * serves an app's spec with its ApiSpec overrides merged in at runtime, the `mix swagger.update`
 * task (PhoenixSpec, which a release runs for the apps it holds), the params and headers it infers
 * from compiled code, and an app's ApiSpec module.
 *
 * @module generators/init_phoenix/gen_swagger
 * @example
 * ```ts
 * import { gen_swagger, gen_api_spec, webSwagger } from "@/generators/init_phoenix/gen_swagger";
 * await gen_swagger(appData);
 * await gen_api_spec(appData, webSwagger(appData));
 * ```
 */
import { join } from "../../utils/path";
import { generateFile } from "..";
import { AppData } from "../../readers/get_app_data";
import { swaggerParams } from "./gen_swagger_params";

/**
 * A Phoenix app that serves Swagger: its OTP app, the lib dir its ApiSpec goes in, its router
 * file and its ApiSpec module
 */
type SwaggerApp = { app: string; libDir: string; router: string; spec: string };

const webSwagger = (
  { AppDir, AppNameSnake, AppNameCamel }: AppData,
  webName: string = "web",
): SwaggerApp => {
  const app = `${AppNameSnake}_${webName}`,
    libDir = join(AppDir, app, "lib", `${AppNameSnake}_web`);
  return {
    app,
    libDir,
    router: join(libDir, "router.ex"),
    spec: `${AppNameCamel}Web.ApiSpec`,
  };
};

const apiSwagger = (
  { AppDir, AppNameSnake }: AppData,
  {
    ApiNameSnake,
    ApiNameCamel,
  }: { ApiNameSnake: string; ApiNameCamel: string },
): SwaggerApp => {
  const app = `${AppNameSnake}_${ApiNameSnake}`,
    libDir = join(AppDir || "", app, "lib", app);
  return {
    app,
    libDir,
    router: join(libDir, "router.ex"),
    spec: `${ApiNameCamel}.ApiSpec`,
  };
};

const swaggerModule = ({
  AppNameCamel,
  AppNameSnake,
}: AppData) => `defmodule ${AppNameCamel}.Swagger do
  @moduledoc """
  Swagger for every Phoenix app in the umbrella, each on its own server. A release writes each
  app's spec from its router (\`mix swagger.update\`, when \`auto_swagger\` is on), and the app
  serves it with Swagger UI at /swaggerui (when \`serve_swagger\` is on). Both flags sit under
  \`config :${AppNameSnake}, :swagger\` in each env's config.

  The spec file holds the routes only. What depends on where things run, such as the auth
  app's URL, is merged in by \`${AppNameCamel}.Swagger.Spec\` when the page asks for it.

  ## Examples

      iex> ${AppNameCamel}.Swagger.enabled?(:serve_swagger)
      true
  """

  @app :${AppNameSnake}

  @doc "Whether a Swagger flag (\`:auto_swagger\` or \`:serve_swagger\`) is on; both default to on."
  def enabled?(flag), do: @app |> Application.get_env(:swagger, []) |> Keyword.get(flag, true)

  @doc "Where an app keeps its spec, under priv."
  def spec_path, do: "priv/openapi.json"
end
`;

const specPlug = ({
  AppNameCamel,
  AppNameSnake,
}: AppData) => `defmodule ${AppNameCamel}.Swagger.Spec do
  @moduledoc """
  Serves an app's OpenAPI spec at /openapi.json: the routes its release wrote to priv, with the
  app's ApiSpec overrides merged over them on each request, so URLs that depend on where things
  run (the auth app's) come from the runtime config.

  ## Examples

      get("/openapi.json", ${AppNameCamel}.Swagger.Spec, app: :${AppNameSnake}_web, spec: ${AppNameCamel}Web.ApiSpec)
  """
  @behaviour Plug

  import Plug.Conn

  @impl true
  def init(opts), do: Map.new(opts)

  @impl true
  def call(conn, %{app: app} = opts) do
    case File.read(Application.app_dir(app, ${AppNameCamel}.Swagger.spec_path())) do
      {:ok, json} ->
        conn |> put_resp_content_type("application/json") |> send_resp(200, merged(json, opts))

      {:error, _} ->
        conn |> send_resp(404, "No spec yet: run mix swagger.update") |> halt()
    end
  end

  defp merged(json, opts) do
    json
    |> Jason.decode!()
    |> deep_merge(stringify(overrides(opts[:spec])))
    |> Jason.encode_to_iodata!()
  end

  defp overrides(nil), do: %{}

  defp overrides(spec),
    do:
      if(Code.ensure_loaded?(spec) and function_exported?(spec, :overrides, 0),
        do: spec.overrides(),
        else: %{}
      )

  defp stringify(map) when is_map(map),
    do: Map.new(map, fn {k, v} -> {to_string(k), stringify(v)} end)

  defp stringify(list) when is_list(list), do: Enum.map(list, &stringify/1)
  defp stringify(value), do: value

  defp deep_merge(left, right) when is_map(left) and is_map(right),
    do: Map.merge(left, right, fn _key, l, r -> deep_merge(l, r) end)

  defp deep_merge(_left, right), do: right
end
`;

const swaggerTask = ({
  AppNameCamel,
  AppNameSnake,
}: AppData) => `defmodule Mix.Tasks.Swagger.Update do
  @shortdoc "Writes the OpenAPI spec of each Phoenix app (or the named ones) for Swagger UI"
  @moduledoc """
  Infers an OpenAPI 3.1 spec of each app's /api routes from its router, JSON views and Ecto
  schemas (PhoenixSpec) and writes it to the app's \`priv/openapi.json\`, which
  \`${AppNameCamel}.Swagger.Spec\` serves at /openapi.json. A release runs it for the apps it holds (when
  \`auto_swagger\` is on); run it yourself to see route changes in development.

  ## Examples

      mix swagger.update                  # every app with a router
      mix swagger.update ${AppNameSnake}_web        # only the named ones
      mix swagger.update --auto           # every app, when auto_swagger is on

  --auto runs only when auto_swagger is on, as a build that serves every app (the server image).

  @errors_schema is the body every error response sends (FallbackController, ErrorJSON): errors
  maps a field or "detail" to a message or messages, error is one message; a 422 also echoes the
  submitted fields.

  PhoenixSpec types what JSON views and changeset casts show. The rest is declared here: every
  4xx response is an Errors body, and a controller that builds bodies inline exports
  __openapi__/0, %{action => %{request: schema, parameters: [parameter], responses: %{status => schema}}},
  looked up by {OpenAPI path, verb}. The params and headers each route reads are listed from its
  compiled code (\`${AppNameCamel}.Swagger.Params\`); a declared parameter replaces an inferred one of
  the same name and place. A declared success replaces every inferred one (PhoenixSpec guesses 201
  for create, 204 for delete); a 4xx the controller did not declare sends the fallback's Errors body.









  Swagger documents the JSON API, not the pages an app serves.

  Controllers generated with auth_tags export __auth_tags__/0: their operations list the names
  as OAuth2 scopes and say which access the route needs.

  Each app's router is its own module that uses Phoenix.Router. From the umbrella root an app
  is a dependency; while it compiles, it is the current project.
  """
  use Mix.Task

  @impl Mix.Task
  def run(args) do
    {opts, names} = OptionParser.parse!(args, strict: [auto: :boolean])
    Mix.Task.run("compile")

    apps =
      if names == [],
        do: Map.keys(Mix.Project.apps_paths() || %{}),
        else: Enum.map(names, &String.to_atom/1)

    if opts[:auto] && !${AppNameCamel}.Swagger.enabled?(:auto_swagger),
      do: Mix.shell().info("Swagger: auto_swagger is off, no spec written"),
      else: Enum.each(apps, &report(&1, write(&1)))
  end

  @doc """
  Writes one app's spec, to its priv in the source and in the build (which a release has
  already copied, and which an app without a priv folder does not have yet). Apps without a
  router are skipped.
  """
  def write(app) do
    case router(app) do
      nil -> :skip
      router -> app |> outputs() |> write_all(spec(app, router))
    end
  end

  defp report(app, {:ok, paths}), do: Mix.shell().info("Swagger: #{app} (#{paths} paths)")
  defp report(_app, :skip), do: :ok

  defp spec(app, router) do
    [router: router, title: title(app), version: "1.0.0"]
    |> PhoenixSpec.OpenAPI.generate()
    |> Map.update!(:paths, &api_paths/1)
    |> Map.update!(:paths, &with_auth_tags(&1, router))
    |> Map.update!(:paths, &${AppNameCamel}.Swagger.Params.infer(&1, router))
    |> declare_types(router)
  end

  defp write_all(files, spec) do
    json = Jason.encode_to_iodata!(spec, pretty: true)

    Enum.each(files, fn file ->
      File.mkdir_p!(Path.dirname(file))
      File.write!(file, json)
    end)

    {:ok, map_size(spec.paths)}
  end

  @errors_schema %{
    type: "object",
    description: "An error: errors by field (or detail), or a single error",
    properties: %{
      errors: %{
        type: "object",
        additionalProperties: %{
          oneOf: [%{type: "string"}, %{type: "array", items: %{type: "string"}}]
        }
      },
      error: %{type: "string"}
    }
  }

  defp declare_types(spec, router) do
    declared = declarations(router)

    spec
    |> Map.update(:components, %{schemas: %{"Errors" => @errors_schema}}, &with_errors_schema/1)
    |> Map.update!(:paths, &declare_paths(&1, declared))
  end

  defp with_errors_schema(components),
    do: Map.update(components, :schemas, %{"Errors" => @errors_schema}, &Map.put(&1, "Errors", @errors_schema))

  defp declare_paths(paths, declared) do
    Map.new(paths, fn {path, ops} ->
      {path, Map.new(ops, fn {verb, op} -> {verb, declare_operation(op, declared[{to_string(path), to_string(verb)}] || %{})} end)}
    end)
  end

  defp declarations(router) do
    for %{path: path, verb: verb, plug: plug, plug_opts: action} <- router.__routes__(),
        Code.ensure_loaded?(plug) and function_exported?(plug, :__openapi__, 0),
        into: %{},
        do: {{openapi_path(path), to_string(verb)}, Map.get(plug.__openapi__(), action, %{})}
  end

  defp openapi_path(path), do: String.replace(path, ~r{:[^/]+}, &("{" <> String.trim_leading(&1, ":") <> "}"))

  defp declare_operation(op, declared) do
    op
    |> declare_request(declared[:request])
    |> declare_parameters(declared[:parameters])
    |> Map.update(:responses, %{}, &declare_responses(&1, declared[:responses] || %{}))
  end

  defp declare_parameters(op, nil), do: op
  defp declare_parameters(op, params),
    do: Map.update(op, :parameters, params, &(Enum.reject(&1, fn param -> declared?(params, param) end) ++ params))

  defp declared?(params, %{name: name, in: place}), do: Enum.any?(params, &(&1.name == name and &1.in == place))
  defp declared?(_params, _param), do: false

  defp declare_request(op, nil), do: op
  defp declare_request(op, schema), do: Map.put(op, :requestBody, %{required: true, content: json_body(schema)})

  defp declare_responses(responses, declared) do
    declared = Map.new(declared, fn {status, schema} -> {to_string(status), schema} end)

    declared
    |> Enum.reduce(without_inferred_success(responses, declared), fn {status, schema}, acc ->
      Map.update(
        acc,
        status,
        %{description: describe_status(status), content: json_body(schema)},
        &Map.put(&1, :content, json_body(schema))
      )
    end)
    |> Map.new(fn {status, response} ->
      {status, error_body(status, response, Map.has_key?(declared, status))}
    end)
  end

  defp describe_status("2" <> _), do: "Success"

  defp describe_status(status),
    do: status |> String.to_integer() |> Plug.Conn.Status.reason_phrase()

  defp without_inferred_success(responses, declared) do
    if Enum.any?(Map.keys(declared), &String.starts_with?(&1, "2")),
      do: Map.reject(responses, fn {status, _} -> String.starts_with?(status, "2") and not Map.has_key?(declared, status) end),
      else: responses
  end

  defp error_body("4" <> _ = _status, response, false),
    do: Map.put(response, :content, json_body(%{"$ref": "#/components/schemas/Errors"}))

  defp error_body(_status, response, _declared?), do: response

  defp json_body(schema), do: %{"application/json" => %{schema: schema}}

  defp api_paths(paths),
    do: Map.filter(paths, fn {path, _ops} -> String.starts_with?(path, "/api") end)

  defp with_auth_tags(paths, router) do
    tagged =
      for %{path: path, verb: verb, plug: plug} <- router.__routes__(),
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

  defp router(app) do
    Application.load(app)

    app
    |> Application.spec(:modules)
    |> List.wrap()
    |> Enum.find(&(Code.ensure_loaded?(&1) and function_exported?(&1, :__routes__, 0)))
  end

  defp title(app), do: app |> Atom.to_string() |> Macro.camelize() |> Kernel.<>(" API")

  defp outputs(app) do
    file = ${AppNameCamel}.Swagger.spec_path()
    source = Path.join((Mix.Project.apps_paths() || %{})[app] || File.cwd!(), file)
    build = Path.join([Mix.Project.build_path(), "lib", Atom.to_string(app), file])
    Enum.uniq([source, build])
  end
end
`;

const apiSpec = (
  { AppNameCamel }: AppData,
  { spec }: SwaggerApp,
) => `defmodule ${spec} do
  @moduledoc """
  What \`${AppNameCamel}.Swagger.Spec\` merges over this app's spec each time it serves /openapi.json:
  the server and, once auth is added, its security schemes, with URLs from the runtime config.

  ## Examples

      iex> ${spec}.overrides() |> Map.has_key?(:servers)
      true
  """

  @doc "Deep-merged over the written spec."
  def overrides do
    %{
      servers: [%{url: "/"}]
    }
  end
end
`;

/** An app's ApiSpec, next to its router */
const gen_api_spec = (appData: AppData, swaggerApp: SwaggerApp) =>
  generateFile(
    {
      dir: swaggerApp.libDir,
      filename: "api_spec.ex",
      content: apiSpec(appData, swaggerApp),
    },
    "gen_api_spec",
  );

/** The core app's shared pieces, used by every app that serves Swagger */
const gen_swagger = (appData: AppData) => {
  const { LibDir, AppNameSnake } = appData,
    lib = join(LibDir, "lib");
  return Promise.all([
    generateFile(
      {
        dir: join(lib, AppNameSnake),
        filename: "swagger.ex",
        content: swaggerModule(appData),
      },
      "gen_swagger",
    ),
    generateFile(
      {
        dir: join(lib, AppNameSnake, "swagger"),
        filename: "spec.ex",
        content: specPlug(appData),
      },
      "gen_swagger",
    ),
    generateFile(
      {
        dir: join(lib, AppNameSnake, "swagger"),
        filename: "params.ex",
        content: swaggerParams(appData),
      },
      "gen_swagger",
    ),
    generateFile(
      {
        dir: join(lib, "mix", "tasks"),
        filename: "swagger.update.ex",
        content: swaggerTask(appData),
      },
      "gen_swagger",
    ),
  ]);
};

export { gen_swagger, gen_api_spec, webSwagger, apiSwagger };
export type { SwaggerApp };
