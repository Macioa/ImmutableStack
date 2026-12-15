/**
 * Writes `<App>.Swagger.Params`, which `mix swagger.update` uses to list the params and headers each
 * route reads in its OpenAPI operation, found in the compiled code instead of per-route declarations.
 *
 * @module generators/init_phoenix/gen_swagger_params
 * @example
 * ```ts
 * import { swaggerParams } from "@/generators/init_phoenix/gen_swagger_params";
 * const content = swaggerParams(appData);
 * ```
 */
import { AppData } from "../../readers/get_app_data";

/** The Swagger.Params module: params from controller actions, headers from plugs, by route */
const swaggerParams = ({
  AppNameCamel,
}: AppData) => `defmodule ${AppNameCamel}.Swagger.Params do
  @moduledoc """
  Lists the params and headers each route reads in its OpenAPI operation, from the compiled code
  (the debug info in the beams), so no controller has to declare them.

  Params come from the controller action: a key matched in the function head is required, a
  \`params["key"]\`, \`Map.get/2,3\` or \`Map.fetch/2\` lookup is optional. The verb decides where they go:
  GET and DELETE read query parameters, POST, PUT and PATCH read fields of the request body.
  Path params stay as PhoenixSpec lists them.

  Headers come from every plug a route passes through (its router pipelines and its controller's
  own plugs) and the action, following calls into the project's own modules: each
  \`get_req_header/2\` or \`req_headers\` lookup with a literal name is a header parameter.

  Every inferred type is a string. A controller's \`__openapi__/0\` declarations replace inferred
  entries of the same name. Keys read indirectly (params passed whole to a context) are not seen;
  PhoenixSpec's request body from the changeset casts covers those.

  ## Examples

      spec |> Map.update!(:paths, &${AppNameCamel}.Swagger.Params.infer(&1, router))
  """

  @depth 4

  @doc "Adds the inferred params and headers to each operation of the spec's paths."
  def infer(paths, router) do
    pipelines = pipelines(router)
    reads = Map.new(router.__routes__(), &{route_key(&1), route_reads(&1, router, pipelines)})

    Map.new(paths, fn {path, ops} ->
      {path,
       Map.new(ops, fn {verb, op} ->
         {verb, with_reads(op, verb, reads[{to_string(path), to_string(verb)}])}
       end)}
    end)
  end

  defp route_key(%{path: path, verb: verb}),
    do:
      {String.replace(path, ~r{:[^/]+}, &("{" <> String.trim_leading(&1, ":") <> "}")),
       to_string(verb)}

  defp route_reads(
         %{plug: controller, plug_opts: action, path: path, verb: verb},
         router,
         pipelines
       ) do
    roots =
      Enum.map(Map.get(pipelines, {path, verb}, []), &{router, &1}) ++
        [{controller, :phoenix_controller_pipeline}, {controller, action}]

    %{params: action_params(controller, action), headers: headers(roots)}
  end

  defp with_reads(op, _verb, nil), do: op

  defp with_reads(op, verb, %{params: params, headers: headers}) do
    op
    |> place_params(verb, Enum.reject(params, &(&1.name in path_names(op))))
    |> add_parameters(Enum.map(headers, &parameter(&1, "header", false)))
  end

  defp path_names(op),
    do: for(%{in: "path", name: name} <- Map.get(op, :parameters, []), do: name)

  defp place_params(op, verb, params) when verb in [:get, :delete, "get", "delete"],
    do: add_parameters(op, Enum.map(params, &parameter(&1.name, "query", &1.required)))

  defp place_params(op, _verb, []), do: op

  defp place_params(op, _verb, params),
    do: Map.update(op, :requestBody, request_body(params), &merge_body(&1, params))

  defp parameter(name, place, required),
    do: %{name: name, in: place, required: required, schema: %{type: "string"}}

  defp add_parameters(op, []), do: op

  defp add_parameters(op, params) do
    Map.update(op, :parameters, params, fn existing ->
      existing ++
        Enum.reject(params, fn p ->
          Enum.any?(existing, &(&1.name == p.name and &1.in == p.in))
        end)
    end)
  end

  defp request_body(params),
    do: %{required: true, content: %{"application/json" => %{schema: object(params)}}}

  defp object(params) do
    %{
      type: "object",
      properties: Map.new(params, &{&1.name, %{type: "string"}}),
      required: for(%{required: true, name: name} <- params, do: name)
    }
  end

  defp merge_body(body, params) do
    update_in(
      body,
      [:content, Access.key("application/json", %{}), Access.key(:schema, %{})],
      &merge_schema(&1, params)
    )
  end

  defp merge_schema(%{type: "object"} = schema, params) do
    inferred = object(params)

    schema
    |> Map.update(:properties, inferred.properties, &Map.merge(inferred.properties, &1))
    |> Map.update(:required, inferred.required, &Enum.uniq(&1 ++ inferred.required))
  end

  defp merge_schema(schema, params) when schema == %{}, do: object(params)
  defp merge_schema(schema, params), do: %{allOf: [schema, object(params)]}

  @doc "Each route's pipelines, by {path, verb}, from the metadata its router's __match_route__/3 clauses return."
  def pipelines(router) do
    for {{:__match_route__, 3}, _kind, _meta, clauses} <- definitions(router),
        {_meta, [verb | _], _guards, {:{}, _, [{:%{}, _, meta} | _]}} <- clauses,
        is_binary(verb),
        into: %{},
        do:
          {{meta[:route], verb |> String.downcase() |> String.to_atom()},
           meta[:pipe_through] || []}
  end

  @doc "The params an action reads: head keys are required, lookups optional. Arity 2, or the lowest above it."
  def action_params(controller, action) do
    case action_clauses(controller, action) do
      [] -> []
      clauses -> clauses |> Enum.map(&clause_keys/1) |> merge_keys()
    end
  end

  defp action_clauses(controller, action) do
    controller
    |> definitions()
    |> Enum.filter(fn {{name, arity}, _kind, _meta, _clauses} ->
      name == action and arity >= 2
    end)
    |> Enum.sort_by(fn {{_name, arity}, _kind, _meta, _clauses} -> arity end)
    |> Enum.take(1)
    |> Enum.flat_map(fn {_fun, _kind, _meta, clauses} -> clauses end)
  end

  defp clause_keys({_meta, [_conn, params | _], _guards, body}) do
    vars = pattern_vars(params)
    %{head: head_keys(params), lookups: lookups(body, vars)}
  end

  defp clause_keys(_clause), do: %{head: [], lookups: []}

  defp merge_keys(clauses) do
    required = clauses |> Enum.map(&MapSet.new(&1.head)) |> Enum.reduce(&MapSet.intersection/2)
    names = clauses |> Enum.flat_map(&(&1.head ++ &1.lookups)) |> Enum.uniq()
    Enum.map(names, &%{name: &1, required: MapSet.member?(required, &1)})
  end

  defp head_keys({:=, _, sides}), do: Enum.flat_map(sides, &head_keys/1)
  defp head_keys({:%{}, _, pairs}), do: for({key, _value} when is_binary(key) <- pairs, do: key)
  defp head_keys(_pattern), do: []

  defp pattern_vars({:=, _, sides}), do: Enum.flat_map(sides, &pattern_vars/1)
  defp pattern_vars({name, _meta, ctx}) when is_atom(name) and is_atom(ctx), do: [name]
  defp pattern_vars(_pattern), do: []

  defp lookups(body, vars) do
    {_ast, keys} = Macro.prewalk(body, [], &lookup(&1, &2, vars))
    Enum.reverse(keys)
  end

  defp lookup({{:., _, [mod, fun]}, _, [{var, _, ctx}, key | _]} = node, acc, vars)
       when mod in [Access, Map] and fun in [:get, :fetch, :fetch!] and is_binary(key) and
              is_atom(ctx),
       do: {node, if(var in vars, do: [key | acc], else: acc)}

  defp lookup(node, acc, _vars), do: {node, acc}

  @doc "The header names read by the given {module, function} roots and the project code they call."
  def headers(roots) do
    {_seen, names} =
      Enum.reduce(roots, {MapSet.new(), []}, fn root, acc -> walk(root, @depth, acc) end)

    names |> Enum.reverse() |> Enum.uniq()
  end

  defp walk(_root, 0, acc), do: acc

  defp walk({mod, fun} = root, depth, {seen, names}) do
    case MapSet.member?(seen, root) or not project_module?(mod) do
      true ->
        {seen, names}

      false ->
        mod
        |> bodies(fun)
        |> Enum.reduce({MapSet.put(seen, root), names}, &walk_body(&1, mod, depth, &2))
    end
  end

  defp walk_body(body, mod, depth, acc) do
    {_ast, {calls, found}} = Macro.prewalk(body, {[], []}, &call(&1, &2, mod))
    {seen, names} = acc
    Enum.reduce(calls, {seen, found ++ names}, &walk(&1, depth - 1, &2))
  end

  defp call(
         {{:., _, [Plug.Conn, :get_req_header]}, _, [_conn, name]} = node,
         {calls, found},
         _mod
       )
       when is_binary(name),
       do: {node, {calls, [name | found]}}

  defp call({{:., _, [_mod, _fun]}, _, args} = node, {calls, found}, mod) when is_list(args) do
    case header_lookup(args) do
      nil -> {node, {remote(node, mod, calls), found}}
      name -> {node, {calls, [name | found]}}
    end
  end

  defp call({fun, _, args} = node, {calls, found}, mod) when is_atom(fun) and is_list(args),
    do: {node, {[{mod, fun} | calls], found}}

  defp call(node, acc, _mod), do: {node, acc}

  defp remote({{:., _, [target, fun]}, _, _args}, _mod, calls)
       when is_atom(target) and is_atom(fun),
       do: [{target, fun} | calls]

  defp remote(_node, _mod, calls), do: calls

  defp header_lookup(args) do
    case Enum.any?(args, &req_headers?/1) do
      true -> Enum.find(args, &is_binary/1)
      false -> nil
    end
  end

  defp req_headers?({{:., _, [_conn, :req_headers]}, _, []}), do: true
  defp req_headers?(_arg), do: false

  defp bodies(mod, fun) do
    for {{name, _arity}, _kind, _meta, clauses} <- definitions(mod),
        name == fun,
        {_meta, _args, _guards, body} <- clauses,
        do: body
  end

  defp project_module?(mod) do
    case :code.which(mod) do
      path when is_list(path) ->
        path |> to_string() |> Path.split() |> Enum.take(-3) |> project_app?()

      _ ->
        false
    end
  end

  defp project_app?([app, "ebin", _file]),
    do: Enum.any?(Map.keys(Mix.Project.apps_paths() || %{}), &(Atom.to_string(&1) == app))

  defp project_app?(_path), do: false

  defp definitions(mod) do
    with path when is_list(path) <- :code.which(mod),
         {:ok, {_, [debug_info: {:debug_info_v1, backend, data}]}} <-
           :beam_lib.chunks(path, [:debug_info]),
         {:ok, %{definitions: definitions}} <- backend.debug_info(:elixir_v1, mod, data, []) do
      definitions
    else
      _ -> []
    end
  end
end
`;

export { swaggerParams };
