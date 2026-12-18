/**
 * Writes the core app's Swagger type modules: Typespec (typespecs to JSON Schema), Responses (what
 * each controller action answers with, from its source) and Auth (each action's @auth as security),
 * which swagger.update uses to type every response and show every route's auth, and Docs (module
 * docs and short names they share).
 *
 * @module generators/init_phoenix/gen_swagger_types
 * @example
 * ```ts
 * import { gen_swagger_types } from "@/generators/init_phoenix/gen_swagger_types";
 * await gen_swagger_types(appData);
 * ```
 */
import { join } from "../../utils/path";
import { generateFile } from "..";
import type { AppData } from "../../readers/get_app_data";

const swagger_typespec = ({
  AppNameCamel,
}: Pick<AppData, "AppNameCamel">) => `defmodule ${AppNameCamel}.Swagger.Typespec do
  @moduledoc """
  Turns compiled typespecs into OpenAPI 3.1 (JSON Schema) schemas, so the spec shows the
  \`@type\`s the JSON views, response bodies and error bodies declare. A type of a compiled module
  becomes a component named \`<Module>.<type>\`, referenced wherever another type uses it; well
  known remote types (String.t, Ecto.UUID.t, DateTime.t, ...) become their JSON form.

  ## Examples

      {schema, components} = ${AppNameCamel}.Swagger.Typespec.return_schema(${AppNameCamel}Web.PostJSON, :show, %{})
      schema
      # => %{"$ref" => "#/components/schemas/PostJSON.show_response"}
  """

  alias ${AppNameCamel}.Swagger.Docs

  @known %{
    {String, :t} => %{type: "string"},
    {Ecto.UUID, :t} => %{type: "string", format: "uuid"},
    {DateTime, :t} => %{type: "string", format: "date-time"},
    {NaiveDateTime, :t} => %{type: "string", format: "date-time"},
    {Date, :t} => %{type: "string", format: "date"},
    {Time, :t} => %{type: "string", format: "time"},
    {Decimal, :t} => %{type: "string", format: "decimal"}
  }

  @builtin %{
    integer: %{type: "integer"},
    non_neg_integer: %{type: "integer", minimum: 0},
    pos_integer: %{type: "integer", minimum: 1},
    neg_integer: %{type: "integer", maximum: -1},
    float: %{type: "number"},
    number: %{type: "number"},
    boolean: %{type: "boolean"},
    binary: %{type: "string"},
    bitstring: %{type: "string"},
    atom: %{type: "string"},
    module: %{type: "string"},
    term: %{},
    any: %{}
  }

  @typedoc "Component schemas by name, collected while converting."
  @type components :: %{String.t() => map()}

  @doc "The schema a function's @spec returns (its clauses' returns, as oneOf), or nil without a spec."
  @spec return_schema(module(), atom(), components()) :: {map() | nil, components()}
  def return_schema(module, fun, components) do
    case returns(module, fun) do
      [] -> {nil, components}
      types -> types |> Enum.map_reduce(components, &convert(&1, module, &2)) |> one_of()
    end
  end

  @doc "A component reference to \`module\`'s \`type\`, converting it (and what it uses) into components."
  @spec type_ref(module(), atom(), components()) :: {map(), components()}
  def type_ref(module, type, components) do
    name = component_name(module, type)

    case Map.has_key?(components, name) do
      true -> {ref(name), components}
      false -> define(module, type, name, components)
    end
  end

  @doc """
  Fills an untyped (term) value of a body with the type of what it wraps: \`data/1\`'s
  \`%{data: term()}\` given \`Offers.describe/1\`'s description becomes \`%{data: description}\`.
  A referenced body is inlined to be filled; without a wrapped type the body is unchanged.
  """
  @spec fill(map() | nil, map() | nil, components()) :: map() | nil
  def fill(outer, nil, _components), do: outer
  def fill(nil, _inner, _components), do: nil

  def fill(%{"$ref" => "#/components/schemas/" <> name} = outer, inner, components) do
    filled = fill(Map.get(components, name, %{}), inner, components)
    if filled == Map.get(components, name), do: outer, else: Map.delete(filled, :description)
  end

  def fill(%{properties: properties} = outer, inner, _components),
    do: %{
      outer
      | properties:
          Map.new(properties, fn {key, value} ->
            {key, if(value == %{}, do: inner, else: value)}
          end)
    }

  def fill(outer, _inner, _components), do: outer

  defp define(module, type, name, components) do
    case fetch_type(module, type) do
      nil ->
        {%{}, components}

      ast ->
        {schema, acc} = convert(ast, module, Map.put(components, name, %{}))
        {ref(name), Map.put(acc, name, with_doc(schema, module, type))}
    end
  end

  defp returns(module, fun) do
    case Code.Typespec.fetch_specs(module) do
      {:ok, specs} ->
        for {{^fun, _arity}, clauses} <- specs, clause <- clauses, do: spec_return(clause)

      :error ->
        []
    end
  end

  defp spec_return({:type, _, :fun, [_args, return]}), do: return
  defp spec_return({:type, _, :bounded_fun, [fun, _constraints]}), do: spec_return(fun)

  defp fetch_type(module, type) do
    with {:ok, types} <- Code.Typespec.fetch_types(module),
         {_kind, {^type, ast, []}} <- Enum.find(types, &named?(&1, type)) do
      ast
    else
      _ -> nil
    end
  end

  defp named?({kind, {name, _ast, []}}, type) when kind in [:type, :opaque], do: name == type
  defp named?(_type, _name), do: false

  defp with_doc(schema, module, type) do
    case Docs.doc(module, {:type, type, 0}) do
      nil -> schema
      doc -> Map.put(schema, :description, doc)
    end
  end

  defp convert({:ann_type, _, [_name, type]}, module, acc), do: convert(type, module, acc)
  defp convert({:paren_type, _, [type]}, module, acc), do: convert(type, module, acc)
  defp convert({:atom, _, nil}, _module, acc), do: {%{type: "null"}, acc}
  defp convert({:atom, _, value}, _module, acc) when is_boolean(value), do: {%{const: value}, acc}

  defp convert({:atom, _, value}, _module, acc),
    do: {%{type: "string", enum: [to_string(value)]}, acc}

  defp convert({:integer, _, value}, _module, acc), do: {%{const: value}, acc}
  defp convert({:type, _, :union, types}, module, acc), do: union(types, module, acc)
  defp convert({:type, _, :map, :any}, _module, acc), do: {%{type: "object"}, acc}
  defp convert({:type, _, :map, fields}, module, acc), do: object(fields, module, acc)
  defp convert({:type, _, nil, []}, _module, acc), do: {%{type: "null"}, acc}

  defp convert({:type, _, list, [item]}, module, acc) when list in [:list, :nonempty_list] do
    {items, acc} = convert(item, module, acc)
    {%{type: "array", items: items}, acc}
  end

  defp convert({:type, _, list, []}, _module, acc) when list in [:list, :nonempty_list],
    do: {%{type: "array"}, acc}

  defp convert({:type, _, :range, [{:integer, _, low}, {:integer, _, high}]}, _module, acc),
    do: {%{type: "integer", minimum: low, maximum: high}, acc}

  defp convert({:type, _, name, []}, _module, acc), do: {Map.get(@builtin, name, %{}), acc}

  defp convert({:remote_type, _, [{:atom, _, module}, {:atom, _, name}, []]}, _module, acc),
    do: remote(module, name, acc)

  defp convert({:user_type, _, name, []}, module, acc), do: type_ref(module, name, acc)
  defp convert(_type, _module, acc), do: {%{}, acc}

  defp remote(module, name, acc) do
    case Map.fetch(@known, {module, name}) do
      {:ok, schema} -> {schema, acc}
      :error -> type_ref(module, name, acc)
    end
  end

  defp union(types, module, acc) do
    {schemas, acc} = Enum.map_reduce(types, acc, &convert(&1, module, &2))

    case Enum.all?(schemas, &match?(%{type: "string", enum: _}, &1)) do
      true -> {%{type: "string", enum: Enum.flat_map(schemas, & &1.enum)}, acc}
      false -> {%{anyOf: Enum.uniq(schemas)}, acc}
    end
  end

  defp object(fields, module, acc) do
    {props, acc} = Enum.map_reduce(fields, acc, &field(&1, module, &2))

    {named, rest} = Enum.split_with(props, &match?({:prop, _, _, _}, &1))

    base =
      %{
        type: "object",
        properties: Map.new(named, fn {:prop, key, schema, _} -> {key, schema} end)
      }
      |> put_required(for {:prop, key, _, true} <- named, do: key)

    {put_additional(base, rest), acc}
  end

  defp field({:type, _, kind, [{:atom, _, :__struct__}, _]}, _module, acc)
       when kind in [:map_field_exact, :map_field_assoc],
       do: {:skip, acc}

  defp field({:type, _, kind, [{:atom, _, key}, value]}, module, acc)
       when kind in [:map_field_exact, :map_field_assoc] do
    {schema, acc} = convert(value, module, acc)
    {{:prop, to_string(key), schema, kind == :map_field_exact}, acc}
  end

  defp field({:type, _, _kind, [_key, value]}, module, acc) do
    {schema, acc} = convert(value, module, acc)
    {{:additional, schema}, acc}
  end

  defp put_required(schema, []), do: schema
  defp put_required(schema, required), do: Map.put(schema, :required, Enum.sort(required))

  defp put_additional(schema, rest) do
    case for {:additional, extra} <- rest, do: extra do
      [] -> schema
      [extra] -> Map.put(schema, :additionalProperties, extra)
      extras -> Map.put(schema, :additionalProperties, %{anyOf: extras})
    end
  end

  defp one_of({[schema], acc}), do: {schema, acc}
  defp one_of({schemas, acc}), do: {%{oneOf: Enum.uniq(schemas)}, acc}

  defp component_name(module, type), do: Docs.short_name(module) <> "." <> Atom.to_string(type)

  defp ref(name), do: %{"$ref" => "#/components/schemas/" <> name}
end
`;

const swagger_responses = ({
  AppNameCamel,
}: Pick<AppData, "AppNameCamel">) => `defmodule ${AppNameCamel}.Swagger.Responses do
  @moduledoc """
  Finds what each controller action answers with, from the controller's source: the view
  template it renders (\`render(conn, :show, ...)\`), or the body function it sends
  (\`json(conn, ResponseBodies.status("sent"))\`), the status set on the way (\`put_status/2\`)
  and the response headers it adds (\`put_resp_header/3\`). Local helpers the action calls are
  followed. The bodies' types then come from those functions' @specs (see
  \`${AppNameCamel}.Swagger.Typespec\`); a body built inline is left to PhoenixSpec.

  ## Examples

      ${AppNameCamel}.Swagger.Responses.of(${AppNameCamel}Web.PostController, :create)
      # => [%{status: 201, body: {:render, ${AppNameCamel}Web.PostJSON, :show}, headers: ["location"]}, ...]

  A body function given another typed call (\`Offers.describe(account) |> ResponseBodies.data()\`)
  records it as the inner call, whose type fills the outer body's untyped (term) value;
  \`Enum.map(values, &Mod.fun/1)\` records \`Mod.fun\`'s type as a list. A view set with
  \`put_view(json: View)\` replaces the controller's default view.
  """

  @typedoc "One answer an action can send: its status, where its body's type is declared, its headers."
  @type answer :: %{
          status: pos_integer(),
          body:
            {:render, module(), atom()}
            | {:call, {module(), atom()}, inner()},
          headers: [String.t()]
        }

  @typedoc "The typed call a body function wraps: one value, or \`Enum.map(values, &Mod.fun/1)\` as a list."
  @type inner :: {module(), atom()} | {:list, {module(), atom()}} | nil

  @doc "Every typed answer the controller's action sends, as found in its source."
  @spec of(module(), atom()) :: [answer()]
  def of(controller, action) do
    case source(controller) do
      nil -> []
      {defs, aliases} -> defs |> answers(action, aliases, controller, MapSet.new()) |> Enum.uniq()
    end
  end

  defp source(controller) do
    with true <- Code.ensure_loaded?(controller),
         path when is_list(path) <- controller.module_info(:compile)[:source],
         {:ok, ast} <- path |> File.read!() |> Code.string_to_quoted() do
      {definitions(ast), aliases(ast, controller)}
    else
      _ -> nil
    end
  end

  defp definitions(ast) do
    {_, defs} =
      Macro.prewalk(ast, %{}, fn
        {kind, _, [head, body]} = node, acc when kind in [:def, :defp] ->
          {node, Map.update(acc, def_name(head), [body], &(&1 ++ [body]))}

        node, acc ->
          {node, acc}
      end)

    defs
  end

  defp def_name({:when, _, [head | _]}), do: def_name(head)
  defp def_name({name, _, _args}), do: name

  defp aliases(ast, controller) do
    {_, found} =
      Macro.prewalk(ast, %{}, fn
        {:alias, _, [{:__aliases__, _, parts} | _]} = node, acc ->
          {node, Map.put(acc, List.last(parts), Module.concat(parts))}

        {:alias, _, [{{:., _, [{:__aliases__, _, base}, :{}]}, _, names}]} = node, acc ->
          {node, Enum.reduce(names, acc, &put_alias(&1, base, &2))}

        node, acc ->
          {node, acc}
      end)

    Map.put(found, :__view__, view(controller))
  end

  defp put_alias({:__aliases__, _, parts}, base, acc),
    do: Map.put(acc, List.last(parts), Module.concat(base ++ parts))

  defp put_alias(_name, _base, acc), do: acc

  defp view(controller),
    do:
      controller
      |> inspect()
      |> String.replace_suffix("Controller", "JSON")
      |> then(&Module.concat([&1]))

  defp answers(defs, name, aliases, controller, seen) do
    case MapSet.member?(seen, name) do
      true ->
        []

      false ->
        defs
        |> Map.get(name, [])
        |> Enum.flat_map(&walk(&1, defs, aliases, controller, MapSet.put(seen, name)))
    end
  end

  defp walk({:|>, _, _} = pipe, defs, aliases, controller, seen) do
    stages = pipe |> Macro.unpipe() |> Enum.map(&elem(&1, 0))
    locals = Enum.flat_map(stages, &local(&1, defs, aliases, controller, seen))
    chain(stages, aliases) ++ with_status(locals, Enum.find_value(stages, &status/1))
  end

  defp walk({name, _, args} = call, defs, aliases, controller, seen)
       when is_atom(name) and is_list(args) do
    case {name, Map.has_key?(defs, name)} do
      {answer, _} when answer in [:render, :json] ->
        chain([call], aliases)

      {_, true} ->
        local(call, defs, aliases, controller, seen) ++
          walk(args, defs, aliases, controller, seen)

      _ ->
        walk(args, defs, aliases, controller, seen)
    end
  end

  defp walk({left, _, right}, defs, aliases, controller, seen),
    do: walk([left, right], defs, aliases, controller, seen)

  defp walk({left, right}, defs, aliases, controller, seen),
    do: walk([left, right], defs, aliases, controller, seen)

  defp walk(nodes, defs, aliases, controller, seen) when is_list(nodes),
    do: Enum.flat_map(nodes, &walk(&1, defs, aliases, controller, seen))

  defp walk(_leaf, _defs, _aliases, _controller, _seen), do: []

  defp local({name, _, args}, defs, aliases, controller, seen)
       when is_atom(name) and is_list(args) do
    case {Map.has_key?(defs, name), Enum.find_value(args, &passed_status/1)} do
      {false, _} -> []
      {true, nil} -> answers(defs, name, aliases, controller, seen)
      {true, code} -> defs |> answers(name, aliases, controller, seen) |> with_status(code)
    end
  end

  defp local(_stage, _defs, _aliases, _controller, _seen), do: []

  defp with_status(answers, nil), do: answers
  defp with_status(answers, code), do: Enum.map(answers, &%{&1 | status: code})

  defp passed_status({:put_status, _, _} = call), do: status(call)

  defp passed_status({:|>, _, _} = pipe),
    do: pipe |> Macro.unpipe() |> Enum.find_value(&passed_status(elem(&1, 0)))

  defp passed_status(_arg), do: nil

  defp chain(calls, aliases) do
    aliases = with_view(aliases, Enum.find_value(calls, &put_view(&1, aliases)))
    status = Enum.find_value(calls, 200, &status/1)
    headers = for {:put_resp_header, _, args} <- calls, name = header_name(args), do: name

    for call <- calls,
        body = body(call, aliases),
        body != nil,
        do: %{status: status, body: body, headers: Enum.uniq(headers)}
  end

  defp with_view(aliases, nil), do: aliases
  defp with_view(aliases, view), do: Map.put(aliases, :__view__, view)

  defp put_view({:put_view, _, args}, aliases) do
    case List.last(args) do
      [json: {:__aliases__, _, parts}] -> resolve(parts, aliases)
      {:__aliases__, _, parts} -> resolve(parts, aliases)
      _ -> nil
    end
  end

  defp put_view(_call, _aliases), do: nil

  defp header_name([name, _value]) when is_binary(name), do: name
  defp header_name([_conn, name, _value]) when is_binary(name), do: name
  defp header_name(_args), do: nil

  defp status({:put_status, _, args}), do: args |> List.last() |> status_code()
  defp status(_call), do: nil

  defp status_code(code) when is_integer(code), do: code
  defp status_code(code) when is_atom(code), do: Plug.Conn.Status.code(code)
  defp status_code(_code), do: nil

  defp body({:render, _, args}, aliases) do
    case Enum.find(args, &is_atom/1) do
      nil -> nil
      template -> {:render, aliases.__view__, template}
    end
  end

  defp body({:json, _, args}, aliases), do: args |> List.last() |> body_call(aliases)
  defp body(_call, _aliases), do: nil

  defp body_call({:|>, _, _} = pipe, aliases) do
    stages = pipe |> Macro.unpipe() |> Enum.map(&elem(&1, 0)) |> Enum.reverse()

    case stages do
      [last, previous | _] -> last |> body_call(aliases) |> with_inner(remote(previous, aliases))
      [last] -> body_call(last, aliases)
    end
  end

  defp body_call({{:., _, [{:__aliases__, _, _}, _fun]}, _, args} = call, aliases),
    do: {:call, remote(call, aliases), args |> List.first() |> remote(aliases)}

  defp body_call(_expression, _aliases), do: nil

  defp with_inner({:call, outer, nil}, inner), do: {:call, outer, inner}
  defp with_inner(body, _inner), do: body

  defp remote({{:., _, [{:__aliases__, _, [:Enum]}, :map]}, _, args}, aliases),
    do: args |> List.last() |> captured(aliases)

  defp remote({{:., _, [{:__aliases__, _, parts}, fun]}, _, _args}, aliases),
    do: {resolve(parts, aliases), fun}

  defp remote({:|>, _, _} = pipe, aliases),
    do: pipe |> Macro.unpipe() |> List.last() |> elem(0) |> remote(aliases)

  defp remote(_expression, _aliases), do: nil

  defp captured({:&, _, [{:/, _, [{{:., _, [{:__aliases__, _, parts}, fun]}, _, _}, 1]}]}, aliases),
    do: {:list, {resolve(parts, aliases), fun}}

  defp captured(_expression, _aliases), do: nil

  defp resolve([first | rest], aliases) do
    case Map.fetch(aliases, first) do
      {:ok, module} -> Module.concat([module | rest])
      :error -> Module.concat([first | rest])
    end
  end
end
`;

const swagger_auth = ({
  AppNameCamel,
}: Pick<AppData, "AppNameCamel">) => `defmodule ${AppNameCamel}.Swagger.Auth do
  @moduledoc """
  Shows each action's declared auth (\`@auth\`, collected into \`__auth__/0\` by
  \`${AppNameCamel}.Utils.DeclareAuth\`) in the OpenAPI spec: \`:public\` routes need no sign-in
  (\`security: []\`), the others need the "auth" scheme with their access tags and groups as
  scopes, and the description says who may call them. The declaration itself is kept as
  \`x-auth\` for tools that read the spec.

  ## Examples

      ${AppNameCamel}.Swagger.Auth.operation(%{}, [access: [:"notes:read"], owner: [account: :current]])
      # => %{security: [%{"auth" => ["notes:read"]}],
      #      description: "Requires access: notes:read. Owned by the signed-in user's current account.",
      #      "x-auth": %{access: ["notes:read"], owner: %{account: "current"}}}
  """

  alias ${AppNameCamel}.Swagger.Docs

  @doc "The declared auth of every routed action: %{{controller, action} => declaration}."
  @spec declarations(module()) :: %{{module(), atom()} => term()}
  def declarations(router) do
    for %{plug: plug, plug_opts: action} <- router.__routes__(),
        Code.ensure_loaded?(plug) and function_exported?(plug, :__auth__, 0),
        Map.has_key?(plug.__auth__(), action),
        into: %{},
        do: {{plug, action}, plug.__auth__()[action]}
  end

  @doc "Puts a declaration's security, requirement text and x-auth on an OpenAPI operation."
  @spec operation(map(), term()) :: map()
  def operation(op, declaration) do
    op
    |> Map.put(:security, security(declaration))
    |> Map.put(:"x-auth", json(declaration))
    |> describe(requirement(declaration))
  end

  defp security(:public), do: []
  defp security(:user), do: [%{"auth" => []}]
  defp security(declaration), do: [%{"auth" => scopes(declaration)}]

  defp scopes(declaration),
    do: declaration |> Keyword.get(:access, []) |> Enum.map(&access_name/1)

  defp access_name({kind, name}) when kind in [:tag, :group], do: "#{kind}:#{name}"
  defp access_name(name), do: to_string(name)

  defp requirement(:public), do: "Public: no sign-in needed."
  defp requirement(:user), do: "Requires a signed-in user."

  defp requirement(declaration) do
    [
      access(Keyword.get(declaration, :access)),
      role(Keyword.get(declaration, :role)),
      owner(Keyword.get(declaration, :owner)),
      filter(Keyword.get(declaration, :filter))
    ]
    |> Enum.reject(&is_nil/1)
    |> Enum.join(" ")
  end

  defp access(nil), do: nil
  defp access(names), do: "Requires access: #{Enum.map_join(names, ", ", &access_name/1)}."

  defp role(nil), do: nil
  defp role(role), do: "Requires the #{role} role in the account."

  defp owner(nil), do: nil
  defp owner(owners), do: Enum.map_join(owners, " ", fn {kind, source} -> owned(kind, source) end)

  defp owned(kind, :current), do: "Owned by the signed-in user's current #{kind}."
  defp owned(kind, :list), do: "Lists only rows of the user's #{kind}s."
  defp owned(kind, :id), do: "The path id is the #{kind}."
  defp owned(kind, {:param, param}), do: "The #{kind} is the path's #{param}."

  defp owned(kind, {schema, field}),
    do: "The #{kind} is the #{Docs.short_name(schema)}'s #{field}."

  defp filter(nil), do: nil
  defp filter(by), do: "Results are filtered by #{by}."

  defp describe(op, text),
    do: Map.update(op, :description, text, fn existing -> existing <> "\\n\\n" <> text end)

  defp json(value) when is_atom(value) and not is_boolean(value) and not is_nil(value),
    do: Atom.to_string(value)

  defp json({schema, field})
       when is_atom(schema) and is_atom(field) and schema not in [:param, :tag, :group],
       do: Docs.short_name(schema) <> "." <> Atom.to_string(field)

  defp json({key, value}) when is_atom(key), do: %{key => json(value)}
  defp json({left, right}), do: [json(left), json(right)]

  defp json(list) when is_list(list) do
    case Keyword.keyword?(list) and list != [] do
      true -> Map.new(list, fn {key, value} -> {key, json(value)} end)
      false -> Enum.map(list, &json/1)
    end
  end

  defp json(value), do: value
end
`;

const swagger_docs = ({
  AppNameCamel,
}: Pick<AppData, "AppNameCamel">) => `defmodule ${AppNameCamel}.Swagger.Docs do
  @moduledoc """
  Reads what the Swagger spec shows from compiled modules: their docs and short names.

  ## Examples

      ${AppNameCamel}.Swagger.Docs.doc(${AppNameCamel}Web.PostController, {:function, :create, 2})
      # => "POST /api/post: creates a post."
      ${AppNameCamel}.Swagger.Docs.short_name(${AppNameCamel}Web.PostJSON)
      # => "PostJSON"
  """

  @doc "The last segment of a module's name."
  @spec short_name(module()) :: String.t()
  def short_name(module), do: module |> Module.split() |> List.last()

  @doc "A module's @moduledoc, or nil when it has none."
  @spec moduledoc(module()) :: String.t() | nil
  def moduledoc(module) do
    case Code.fetch_docs(module) do
      {:docs_v1, _, _, _, %{"en" => doc}, _, _} -> doc
      _ -> nil
    end
  end

  @doc "The doc of one entry, e.g. \`{:function, :create, 2}\` or \`{:type, :t, 0}\`, or nil."
  @spec doc(module(), {atom(), atom(), arity()}) :: String.t() | nil
  def doc(module, entry) do
    with {:docs_v1, _, _, _, _, _, docs} <- Code.fetch_docs(module),
         {_, _, _, %{"en" => doc}, _} <- Enum.find(docs, &(elem(&1, 0) == entry)) do
      doc
    else
      _ -> nil
    end
  end
end
`;

/** The Swagger type modules, beside spec.ex in lib/<app>/swagger */
const gen_swagger_types = ({ LibDir, AppNameSnake, AppNameCamel }: AppData) => {
  const dir = join(LibDir, "lib", AppNameSnake, "swagger");
  return Promise.all(
    [
      ["typespec.ex", swagger_typespec({ AppNameCamel })],
      ["responses.ex", swagger_responses({ AppNameCamel })],
      ["auth.ex", swagger_auth({ AppNameCamel })],
      ["docs.ex", swagger_docs({ AppNameCamel })],
    ].map(([filename, content]) => generateFile({ dir, filename, content }, "gen_swagger_types")),
  );
};

export { gen_swagger_types };
