/**
 * Writes the core app's Swagger request reader: Source (a project module's parsed functions) and
 * Requests (the params, headers and body fields each controller action reads, found in its source
 * and the functions it calls), which swagger.update lists on every route, and their test.
 *
 * @module generators/init_phoenix/gen_swagger_requests
 * @example
 * ```ts
 * import { gen_swagger_requests } from "@/generators/init_phoenix/gen_swagger_requests";
 * await gen_swagger_requests(appData);
 * ```
 */
import { join } from "../../utils/path";
import { generateFiles } from "..";
import type { AppData } from "../../readers/get_app_data";

type Named = Pick<AppData, "AppNameCamel">;

const swagger_source = ({ AppNameCamel }: Named) => `defmodule ${AppNameCamel}.Swagger.Source do
  @moduledoc """
  Parses a compiled module's source into what \`${AppNameCamel}.Swagger.Requests\` and
  \`${AppNameCamel}.Swagger.Responses\` read: its functions' clauses, aliases and module attributes.

  ## Examples

      source = ${AppNameCamel}.Swagger.Source.of(${AppNameCamel}Web.PostController)
      source.defs[:create]
      # => [%{args: [conn, params], guards: [], body: ast}]
  """

  @typedoc "One function clause: its argument patterns, guards, body and the blocks after it (rescue, else, ...)."
  @type clause :: %{
          args: [Macro.t()],
          guards: [Macro.t()],
          body: Macro.t(),
          handlers: [Macro.t()]
        }

  @typedoc "A parsed module."
  @type t :: %{
          module: module(),
          defs: %{atom() => [clause()]},
          aliases: %{atom() => module()},
          attrs: %{atom() => Macro.t()}
        }

  @doc "The parsed source of a project module, or nil for any other: a dependency's is never parsed."
  @spec of(module()) :: t() | nil
  def of(module) do
    case module |> path() |> Path.split() |> Enum.member?("deps") do
      true -> nil
      false -> parse(module)
    end
  end

  @doc "The parsed source of any module, or nil when there is none to read."
  @spec parse(module()) :: t() | nil
  def parse(module) do
    with {:ok, code} <- module |> path() |> File.read(),
         {:ok, ast} <- Code.string_to_quoted(code) do
      ast = module_ast(ast, module)
      %{module: module, defs: definitions(ast), aliases: aliases(ast), attrs: attributes(ast)}
    else
      _ -> nil
    end
  end

  defp path(module) do
    case Code.ensure_loaded?(module) do
      true -> to_string(module.module_info(:compile)[:source])
      false -> ""
    end
  end

  @doc "The module an alias's parts name, through the source's aliases."
  @spec resolve([atom()], %{atom() => module()}) :: module()
  def resolve([first | rest], aliases), do: Module.concat([Map.get(aliases, first, first) | rest])

  @doc "The clauses a call with this many arguments can reach, default arguments included."
  @spec clauses(t(), atom(), arity()) :: [clause()]
  def clauses(source, name, arity) do
    source.defs
    |> Map.get(name, [])
    |> Enum.filter(fn %{args: args} ->
      arity in (length(args) - Enum.count(args, &match?({:\\\\, _, _}, &1)))..length(args)
    end)
  end

  @doc "A list written out in the source (a list, ~w, an attribute, or those joined by ++), or nil."
  @spec list(Macro.t(), t()) :: [atom() | String.t()] | nil
  def list({:@, _, [{name, _, _}]}, source), do: source.attrs |> Map.get(name) |> list(source)

  def list({:++, _, [left, right]}, source) do
    case {list(left, source), list(right, source)} do
      {left, right} when is_list(left) and is_list(right) -> left ++ right
      _ -> nil
    end
  end

  def list({:sigil_w, _, [{:<<>>, _, [words]}, modifiers]}, _source) when is_binary(words) do
    case modifiers do
      ~c"a" -> words |> String.split() |> Enum.map(&String.to_atom/1)
      _ -> String.split(words)
    end
  end

  def list(values, _source) when is_list(values),
    do: if(Enum.all?(values, &(is_atom(&1) or is_binary(&1))), do: values)

  def list(_expression, _source), do: nil

  defp module_ast(ast, module) do
    {_, found} =
      Macro.prewalk(ast, nil, fn
        {:defmodule, _, [{:__aliases__, _, parts}, [do: body]]} = node, nil ->
          {node, if(Module.concat(parts) == module, do: body)}

        node, found ->
          {node, found}
      end)

    found || ast
  end

  defp definitions(ast) do
    {_, defs} =
      Macro.prewalk(ast, %{}, fn
        {kind, _, [head, [{:do, body} | handlers]]} = node, acc when kind in [:def, :defp] ->
          {name, args, guards} = head(head)

          clause = %{
            args: args,
            guards: guards,
            body: body,
            handlers: Keyword.values(handlers)
          }

          {node, Map.update(acc, name, [clause], &(&1 ++ [clause]))}

        node, acc ->
          {node, acc}
      end)

    defs
  end

  defp head({:when, _, [head | guards]}) do
    {name, args, _guards} = head(head)
    {name, args, guards}
  end

  defp head({name, _, args}) when is_list(args), do: {name, args, []}
  defp head({name, _, _no_args}), do: {name, [], []}

  defp aliases(ast) do
    {_, found} =
      Macro.prewalk(ast, %{}, fn
        {:alias, _, [{:__aliases__, _, parts}, [as: {:__aliases__, _, [name]}]]} = node, acc ->
          {node, Map.put(acc, name, Module.concat(parts))}

        {:alias, _, [{:__aliases__, _, parts} | _]} = node, acc ->
          {node, Map.put(acc, List.last(parts), Module.concat(parts))}

        {:alias, _, [{{:., _, [{:__aliases__, _, base}, :{}]}, _, names}]} = node, acc ->
          {node, Enum.reduce(names, acc, &put_alias(&1, base, &2))}

        node, acc ->
          {node, acc}
      end)

    found
  end

  defp put_alias({:__aliases__, _, parts}, base, acc),
    do: Map.put(acc, List.last(parts), Module.concat(base ++ parts))

  defp put_alias(_name, _base, acc), do: acc

  defp attributes(ast) do
    {_, found} =
      Macro.prewalk(ast, %{}, fn
        {:@, _, [{name, _, [value]}]} = node, acc -> {node, Map.put_new(acc, name, value)}
        node, acc -> {node, acc}
      end)

    found
  end
end
`;

const swagger_requests = ({ AppNameCamel }: Named) => `defmodule ${AppNameCamel}.Swagger.Requests do
  @moduledoc """
  Finds what each controller action reads from the request, from the source of the controller and
  of the project's functions it hands its params or conn to, so no route lists its own params:

    * param keys: \`%{"email" => email}\` in a function head or match, \`params["code"]\`,
      \`Map.get/fetch/take(params, ...)\`, and the fields a changeset casts them to
    * request headers: \`get_req_header(conn, "origin")\`
    * paging (\`Paginate.split_page_opts/1\`) and field filters (\`DynamicQuery.by_schema/2\`)

  \`operation/2\` puts them on an OpenAPI operation: GET and DELETE params as query parameters,
  the others as body fields. A key is required when every clause of the action needs it; a cast
  field is when the changeset requires it and the row has no value yet (a POST, or a virtual field). The Authorization
  header is left to the security scheme, as OpenAPI ignores it as a parameter.

  Types come from the schema a param is cast to or a guard (\`when is_boolean(on)\`), else string.
  A controller's __openapi__/0 overrides what is found here.

  ## Examples

      ${AppNameCamel}.Swagger.Requests.of(${AppNameCamel}Web.PostController, :index).reads
      # => [%{in: :params, path: ["page"], required: false, schema: %{type: "integer", ...}}, ...]
  """

  alias ${AppNameCamel}.Swagger.Source
  alias ${AppNameCamel}.Utils.{DynamicQuery, Paginate}

  @typedoc """
  One key the action reads: where from, its path (nested keys follow their parent), whether the
  request must have it (\`:create\`: only when creating a row) and its schema, when known.
  """
  @type read :: %{
          in: :params | :query | :header,
          path: [String.t()],
          required: boolean() | :create,
          schema: map() | nil
        }

  @root %{in: :params, at: [], only: nil, drop: []}
  @conn_params %{params: :params, body_params: :params, query_params: :query}
  @lookups [:get, :get_lazy, :fetch, :fetch!, :has_key?, :pop]
  @branches [:cond, :fn, :for, :try, :&, :receive]
  @guards %{
    is_binary: %{type: "string"},
    is_integer: %{type: "integer"},
    is_number: %{type: "number"},
    is_boolean: %{type: "boolean"},
    is_map: %{type: "object"},
    is_list: %{type: "array", items: %{}}
  }
  @max_depth 8

  @doc "What the action reads, and whether it also takes a list of rows as the body."
  @spec of(module(), atom()) :: %{reads: [read()], list: boolean()}
  def of(controller, action) do
    case Source.of(controller) do
      nil ->
        %{reads: [], list: false}

      source ->
        clauses = Source.clauses(source, action, 2)
        roles = [[:conn], [@root]]

        %{
          reads: clauses |> Enum.reject(&ignores_params?/1) |> visit(roles, source, action, []),
          list: Enum.any?(clauses, &list_clause?(&1, roles))
        }
    end
  end

  @doc "Puts what the routed action reads on its operation, as parameters and body fields."
  @spec operation(map(), map()) :: map()
  def operation(op, %{plug: controller, plug_opts: action, path: path, verb: verb}) do
    %{reads: reads, list: list?} = of(controller, action)
    in_path = for ":" <> name <- String.split(path, "/"), do: name

    {headers, params} =
      reads
      |> Enum.reject(&(&1.in != :header and hd(&1.path) in in_path))
      |> Enum.split_with(&(&1.in == :header))

    {query, body} = Enum.split_with(params, &(&1.in == :query or verb in [:get, :delete]))

    op
    |> put_parameters(query_parameters(query, list?) ++ header_parameters(headers))
    |> put_body(body, verb, list? and in_path == [])
  end

  defp query_parameters(reads, optional?) do
    for %{path: [name], required: required, schema: schema} <- reads,
        do: parameter(name, "query", required == true and not optional?, schema)
  end

  defp header_parameters(reads) do
    for %{path: [name]} <- reads,
        name != "authorization",
        do: parameter(name, "header", false, nil)
  end

  defp parameter(name, place, required, schema),
    do: %{name: name, in: place, required: required, schema: schema || %{type: "string"}}

  defp put_parameters(op, []), do: op
  defp put_parameters(op, found), do: Map.update(op, :parameters, found, &(&1 ++ found))

  defp put_body(op, [], _verb, _list?), do: op

  defp put_body(op, reads, verb, list?) do
    body = %{required: true, content: %{"application/json" => %{schema: object(reads, [], verb)}}}

    Map.put(
      op,
      :requestBody,
      if(list?, do: Map.put(body, :description, "One object, or a list of them."), else: body)
    )
  end

  defp object(reads, at, verb) do
    fields = Enum.filter(reads, &(Enum.drop(&1.path, -1) == at))

    required =
      for %{path: path, required: kind} <- fields, required?(kind, verb), do: List.last(path)

    schema = %{
      type: "object",
      properties: Map.new(fields, &{List.last(&1.path), field(&1, reads, verb)})
    }

    if required == [], do: schema, else: Map.put(schema, :required, Enum.sort(required))
  end

  defp field(%{path: path, schema: schema}, reads, verb) do
    case Enum.any?(reads, &(Enum.drop(&1.path, -1) == path)) do
      true -> object(reads, path, verb)
      false -> schema || %{type: "string"}
    end
  end

  defp required?(:create, verb), do: verb == :post
  defp required?(required, _verb), do: required

  defp visit(clauses, roles, source, fun, seen) do
    context = %{source: source, fun: fun, seen: seen}

    clauses
    |> Enum.reject(&list_clause?(&1, roles))
    |> Enum.map(fn clause ->
      {env, head} = bind_all(clause.args, roles, %{})
      {_value, _env, body} = eval(clause.body, env, context)
      typed = if seen == [], do: guard_types(clause.guards, env), else: []
      merge(typed ++ head ++ body)
    end)
    |> agree()
  end

  defp agree(clauses) do
    clauses
    |> Enum.concat()
    |> merge()
    |> Enum.map(&%{&1 | required: weakest(for reads <- clauses, do: required_in(reads, &1))})
  end

  defp required_in(reads, %{in: place, path: path}),
    do: Enum.find_value(reads, false, &(&1.in == place and &1.path == path and &1.required))

  defp weakest(required) do
    cond do
      false in required -> false
      :create in required -> :create
      true -> true
    end
  end

  defp merge(reads) do
    reads
    |> Enum.group_by(&{&1.in, &1.path})
    |> Enum.map(fn {_key, [first | _] = same} ->
      kinds = Enum.map(same, & &1.required)

      %{
        first
        | required: Enum.find([true, :create], false, &(&1 in kinds)),
          schema: Enum.find_value(same, & &1.schema)
      }
    end)
  end

  defp optional(reads), do: Enum.map(reads, &%{&1 | required: false})

  defp ignores_params?(%{args: [_conn, {name, _, context}]})
       when is_atom(name) and is_atom(context),
       do: name |> Atom.to_string() |> String.starts_with?("_")

  defp ignores_params?(_clause), do: false

  defp list_clause?(%{args: args, guards: guards}, roles) do
    {env, _reads} = bind_all(args, roles, %{})

    guards
    |> guarded()
    |> Enum.any?(fn {guard, name} ->
      guard == :is_list and Enum.any?(params(env[name]), &(&1.at == []))
    end)
  end

  defp guarded(guards) do
    for {guard, _, [{name, _, context}]} when is_map_key(@guards, guard) and is_atom(context) <-
          Macro.prewalker(guards),
        do: {guard, name}
  end

  defp guard_types(guards, env) do
    for {guard, name} <- guarded(guards), %{at: [_ | _]} = role <- params(env[name]) do
      %{in: role.in, path: role.at, required: false, schema: @guards[guard]}
    end
  end

  defp roles(value) when is_list(value), do: value
  defp roles(_value), do: []

  defp params(value), do: value |> roles() |> Enum.filter(&is_map/1)

  defp bind_all(patterns, values, env) do
    patterns
    |> Enum.zip(values)
    |> Enum.reduce({env, []}, fn {pattern, value}, {env, reads} ->
      {env, found} = bind(pattern, value, env)
      {env, reads ++ found}
    end)
  end

  defp bind({:\\\\, _, [pattern, _default]}, value, env), do: bind(pattern, value, env)
  defp bind({:=, _, [left, right]}, value, env), do: bind_all([left, right], [value, value], env)
  defp bind({:when, _, [pattern | _guards]}, value, env), do: bind(pattern, value, env)
  defp bind({:%, _, [_struct, map]}, value, env), do: bind(map, value, env)

  defp bind({:%{}, _, pairs}, value, env) do
    Enum.reduce(pairs, {env, []}, fn {key, pattern}, {env, reads} ->
      {inner, found} = lookup(value, key, true)
      {env, nested} = bind(pattern, inner, env)
      {env, reads ++ Enum.map(found, &%{&1 | schema: matched(pattern)}) ++ nested}
    end)
  end

  defp bind({left, right}, value, env), do: bind_all([left, right], parts(value, 2), env)

  defp bind({:{}, _, patterns}, value, env),
    do: bind_all(patterns, parts(value, length(patterns)), env)

  defp bind({name, _, context}, value, env) when is_atom(name) and is_atom(context),
    do: {Map.put(env, name, value), []}

  defp bind(_pattern, _value, env), do: {env, []}

  defp matched({:%{}, _, _}), do: @guards.is_map
  defp matched({:=, _, [left, right]}), do: matched(left) || matched(right)
  defp matched(_pattern), do: nil

  defp parts({:tuple, values}, _size), do: values
  defp parts(_value, size), do: List.duplicate([], size)

  defp lookup(value, key, required) when is_binary(key) do
    open = value |> params() |> Enum.filter(&open?(&1, key))
    required = required and match?([_], roles(value))

    {Enum.map(open, &%{@root | in: &1.in, at: &1.at ++ [key]}),
     Enum.map(open, &%{in: &1.in, path: &1.at ++ [key], required: required, schema: nil})}
  end

  defp lookup(value, key, _required) when is_map_key(@conn_params, key) do
    case :conn in roles(value) do
      true -> {[%{@root | in: @conn_params[key]}], []}
      false -> {[], []}
    end
  end

  defp lookup(_value, _key, _required), do: {[], []}

  defp open?(%{only: only, drop: drop}, key), do: (only == nil or key in only) and key not in drop

  defp eval({:__block__, _, lines}, env, context) do
    Enum.reduce(lines, {[], env, []}, fn line, {_value, env, reads} ->
      {value, env, found} = eval(line, env, context)
      {value, env, reads ++ found}
    end)
  end

  defp eval({operator, _, [pattern, expression]}, env, context) when operator in [:=, :<-] do
    {value, env, reads} = eval(expression, env, context)
    {env, found} = bind(pattern, value, env)
    {value, env, reads ++ found}
  end

  defp eval({:|>, _, _} = pipe, env, context) do
    [{first, _} | calls] = Macro.unpipe(pipe)

    calls
    |> Enum.reduce(first, fn {call, position}, piped -> Macro.pipe(piped, call, position) end)
    |> eval(env, context)
  end

  defp eval({:case, _, [subject, [do: clauses]]}, env, context) do
    {value, env, reads} = eval(subject, env, context)
    {result, found} = branches(clauses, value, env, context)
    {result, env, reads ++ found}
  end

  defp eval({:with, _, parts}, env, context) do
    {steps, [blocks]} = Enum.split(parts, -1)
    {_value, inner, reads} = eval({:__block__, [], steps}, env, context)
    {value, _inner, found} = eval(blocks[:do], inner, context)
    {_result, refused} = branches(blocks[:else] || [], [], env, context)
    {value, env, reads ++ found ++ refused}
  end

  defp eval({operator, _, [left, right]}, env, context) when operator in [:||, :&&, :or, :and] do
    {first, env, reads} = eval(left, env, context)
    {second, _env, found} = eval(right, env, context)
    {roles(first) ++ roles(second), env, reads ++ optional(found)}
  end

  defp eval({branch, _, [subject, blocks]}, env, context) when branch in [:if, :unless] do
    {_value, env, reads} = eval(subject, env, context)
    {values, found} = blocks |> Keyword.values() |> each(env, context)
    {Enum.flat_map(values, &roles/1), env, reads ++ optional(found)}
  end

  defp eval({branch, _, parts}, env, context) when branch in @branches do
    {_values, reads} = each(parts, env, context)
    {[], env, optional(reads)}
  end

  defp eval({:->, _, [patterns, body]}, env, context) do
    {_values, reads} = each(patterns ++ [body], env, context)
    {[], env, reads}
  end

  defp eval({:%{}, _, [{:|, _, [base, changes]}]}, env, context) do
    {value, _env, reads} = eval(base, env, context)
    {_values, found} = changes |> Enum.map(&elem(&1, 1)) |> each(env, context)
    {value, env, reads ++ found}
  end

  defp eval({:%{}, _, pairs}, env, context) do
    {_values, reads} = pairs |> Enum.map(&elem(&1, 1)) |> each(env, context)
    {[], env, reads}
  end

  defp eval({:{}, _, parts}, env, context), do: tuple(parts, env, context)

  defp eval({{:., _, [Access, :get]}, _, [subject, key]}, env, context),
    do: look_up(subject, key, env, context)

  defp eval({{:., _, [{:__aliases__, _, parts}, fun]}, _, args}, env, context),
    do: call({Source.resolve(parts, context.source.aliases), fun}, args, env, context)

  defp eval({{:., _, [{:__MODULE__, _, _}, fun]}, _, args}, env, context),
    do: call({context.source.module, fun}, args, env, context)

  defp eval({{:., _, [subject, field]}, _, []}, env, context) when is_atom(field) do
    {value, env, reads} = eval(subject, env, context)
    {inner, _found} = lookup(value, field, false)
    {inner, env, reads}
  end

  defp eval({name, _, context}, env, _context) when is_atom(name) and is_atom(context),
    do: {Map.get(env, name, []), env, []}

  defp eval({name, _, args}, env, context) when is_atom(name) and is_list(args),
    do: call({nil, name}, args, env, context)

  defp eval({called, _, args}, env, context) when is_list(args),
    do: eval([called | args], env, context)

  defp eval({left, right}, env, context), do: tuple([left, right], env, context)

  defp eval(values, env, context) when is_list(values) do
    {_values, reads} = each(values, env, context)
    {[], env, reads}
  end

  defp eval(_literal, env, _context), do: {[], env, []}

  defp tuple(parts, env, context) do
    {values, reads} = each(parts, env, context)
    {{:tuple, values}, env, reads}
  end

  defp each(expressions, env, context) do
    Enum.map_reduce(expressions, [], fn expression, reads ->
      {value, _env, found} = eval(expression, env, context)
      {value, reads ++ found}
    end)
  end

  defp branches(clauses, value, env, context) do
    {values, reads} =
      Enum.map_reduce(clauses, [], fn {:->, _, [[pattern], body]}, reads ->
        {env, found} = bind(pattern, value, env)
        {result, _env, nested} = eval(body, env, context)
        {result, reads ++ found ++ nested}
      end)

    {Enum.flat_map(values, &roles/1), optional(reads)}
  end

  defp look_up(subject, key, env, context, required \\\\ false) do
    {value, env, reads} = eval(subject, env, context)
    {inner, found} = lookup(value, key, required)
    {inner, env, reads ++ found}
  end

  defp call({_module, :get_req_header}, [conn, name], env, context) when is_binary(name) do
    {_value, env, reads} = eval(conn, env, context)
    {[], env, reads ++ [%{in: :header, path: [name], required: false, schema: nil}]}
  end

  defp call({module, lookup}, [subject, key | _], env, context)
       when module != nil and lookup in @lookups and is_binary(key),
       do: look_up(subject, key, env, context, lookup == :fetch!)

  defp call({module, :get}, [subject, :id], env, context) when module not in [nil, Map, Keyword],
    do: look_up(subject, "id", env, context, true)

  defp call({Map, :take}, [subject, keys], env, context) do
    {value, env, reads} = eval(subject, env, context)

    case Source.list(keys, context.source) do
      nil ->
        {value, env, reads}

      keys ->
        found =
          keys |> Enum.filter(&is_binary/1) |> Enum.flat_map(&elem(lookup(value, &1, false), 1))

        {Enum.map(params(value), &%{&1 | only: keys}), env, reads ++ found}
    end
  end

  defp call({Map, change}, [subject, keys | rest], env, context)
       when change in [:drop, :delete, :put, :put_new, :merge] do
    {value, env, reads} = eval(subject, env, context)
    {_values, found} = each([keys | rest], env, context)
    set = set_keys(keys, context)
    {Enum.map(params(value), &%{&1 | drop: &1.drop ++ set}), env, reads ++ found}
  end

  defp call({Paginate, :split_page_opts}, [subject], env, context) do
    {value, env, reads} = eval(subject, env, context)
    rest = Enum.map(params(value), &%{&1 | drop: &1.drop ++ Paginate.page_opts()})

    paging =
      for %{in: place, at: at} <- params(value), {name, schema} <- Paginate.page_params() do
        %{in: place, path: at ++ [name], required: false, schema: schema}
      end

    {{:tuple, [rest, []]}, env, reads ++ paging}
  end

  defp call({DynamicQuery, :by_schema}, [subject, {:__aliases__, _, parts}], env, context) do
    {value, env, reads} = eval(subject, env, context)
    schema = Source.resolve(parts, context.source.aliases)
    {[], env, reads ++ cast_fields(value, schema, filters(schema), [])}
  end

  defp call({module, :cast}, [subject, given, fields | _], env, context)
       when module in [nil, Ecto.Changeset] do
    {_struct, env, reads} = eval(subject, env, context)
    {value, env, found} = eval(given, env, context)
    schema = struct_module(subject, context) || context.source.module
    fields = fields |> Source.list(context.source) |> List.wrap() |> Enum.filter(&is_atom/1)
    cast = cast_fields(value, schema, fields, validated(:validate_required, context))
    {[], env, reads ++ found ++ cast ++ confirmations(value, fields, context)}
  end

  defp call(target, args, env, context) do
    {values, reads} = each(args, env, context)
    result = if List.first(values) == [:conn], do: [:conn], else: []
    {result, env, reads ++ follow(target, values, context)}
  end

  defp follow({module, fun}, values, %{source: source, seen: seen}) do
    key = {module || source.module, fun, values}

    with true <- Enum.any?(values, &(roles(&1) != [])),
         true <- key not in seen and length(seen) < @max_depth,
         %{} = target <- if(module, do: Source.of(module), else: source) do
      target |> Source.clauses(fun, length(values)) |> visit(values, target, fun, [key | seen])
    else
      _ -> []
    end
  end

  defp set_keys({:%{}, _, pairs}, _context),
    do: for({key, _value} when is_binary(key) <- pairs, do: key)

  defp set_keys(key, _context) when is_binary(key), do: [key]

  defp set_keys(keys, context),
    do: keys |> Source.list(context.source) |> List.wrap() |> Enum.filter(&is_binary/1)

  defp struct_module({:%, _, [{:__aliases__, _, parts}, _fields]}, context),
    do: Source.resolve(parts, context.source.aliases)

  defp struct_module(_expression, _context), do: nil

  defp cast_fields(value, schema, fields, required) do
    for %{in: place, at: at} = role <- params(value),
        ecto_schema?(schema),
        field <- fields,
        name = Atom.to_string(field),
        open?(role, name) do
      %{
        in: place,
        path: at ++ [name],
        required: match?([_], params(value)) and field in required and needed(schema, field),
        schema: field_schema(schema, field)
      }
    end
  end

  defp needed(schema, field), do: schema.__schema__(:type, field) == nil or :create

  defp confirmations(value, fields, context) do
    for %{in: place, at: at} = role <- params(value),
        field <- validated(:validate_confirmation, context),
        field in fields,
        name = "#{field}_confirmation",
        open?(role, name),
        do: %{in: place, path: at ++ [name], required: false, schema: nil}
  end

  defp ecto_schema?(module),
    do: Code.ensure_loaded?(module) and function_exported?(module, :__schema__, 2)

  defp filters(schema) do
    case ecto_schema?(schema) do
      true ->
        Enum.filter(
          schema.__schema__(:fields) -- schema.__schema__(:redact_fields),
          &(field_schema(schema, &1)[:type] not in [nil, "object", "array"])
        )

      false ->
        []
    end
  end

  defp field_schema(schema, field),
    do: type_schema(schema.__schema__(:type, field) || schema.__schema__(:virtual_type, field))

  defp type_schema({:parameterized, {Ecto.Embedded, %{cardinality: many, related: schema}}}) do
    fields = Map.new(schema.__schema__(:fields), &{&1, field_schema(schema, &1)})
    object = %{type: "object", properties: fields}
    if many == :many, do: %{type: "array", items: object}, else: object
  end

  defp type_schema(type), do: PhoenixSpec.TypeMapping.to_openapi(type)

  defp validated(check, %{source: source, fun: fun}) do
    for name <- reachable(source, [fun], []),
        %{body: body} <- Map.get(source.defs, name, []),
        {^check, _, args} when is_list(args) <- Macro.prewalker(body),
        field <- Enum.find_value(args, [], &named_fields(&1, source)),
        do: field
  end

  defp named_fields(field, _source) when is_atom(field), do: [field]

  defp named_fields(argument, source) do
    case Source.list(argument, source) do
      [_ | _] = fields -> fields
      _ -> nil
    end
  end

  defp reachable(_source, [], seen), do: seen

  defp reachable(source, [name | rest], seen) do
    case name in seen do
      true -> reachable(source, rest, seen)
      false -> reachable(source, called(source, name) ++ rest, [name | seen])
    end
  end

  defp called(source, name) do
    for %{body: body} <- Map.get(source.defs, name, []),
        {called, _, args} when is_atom(called) and is_list(args) <- Macro.prewalker(body),
        Map.has_key?(source.defs, called),
        do: called
  end
end
`;

const swagger_requests_test = ({
  AppNameCamel,
}: Named) => `defmodule ${AppNameCamel}.Swagger.RequestsTest do
  @moduledoc """
  Finds the params and headers of a fixture controller from its source.

  ## Examples

      mix test test/swagger/requests_test.exs
  """
  use ExUnit.Case, async: true

  alias ${AppNameCamel}.Swagger.Requests

  defmodule Item do
    @moduledoc false
    use Ecto.Schema
    import Ecto.Changeset

    @primary_key {:id, :binary_id, autogenerate: true}
    schema "items" do
      field(:name, :string)
      field(:size, :integer)
      field(:meta, :map)
      field(:secret, :string, virtual: true)
    end

    def changeset(item, attrs),
      do: item |> cast(attrs, [:name, :size, :secret]) |> validate_required([:name, :secret])
  end

  defmodule ItemController do
    @moduledoc false
    import Plug.Conn

    alias ${AppNameCamel}.Swagger.RequestsTest.Item
    alias ${AppNameCamel}.Utils.{DynamicQuery, Paginate}

    def index(conn, params) do
      {filters, page} = Paginate.split_page_opts(params)
      {conn, DynamicQuery.by_schema(filters, Item), page}
    end

    def create(conn, items) when is_list(items), do: {conn, items}
    def create(conn, params), do: {origin(conn), save(%Item{}, params)}

    def update(conn, %{"id" => id} = params), do: {conn, id, save(%Item{}, params)}

    def move(conn, %{"to" => to, "force" => force} = params) when is_boolean(force),
      do: {conn, to, params["note"], Map.take(params, ["by"])}

    def move(conn, %{"to" => to}), do: {conn, to}
    def move(conn, _params), do: conn

    def sign_in(conn, params) do
      given = params["user"] || params
      {get_req_header(conn, "authorization"), given["email"]}
    end

    defp save(item, params), do: Item.changeset(item, params)
    defp origin(conn), do: get_req_header(conn, "origin")
  end

  defp operation(action, verb, path \\\\ "/api/item"),
    do:
      Requests.operation(%{}, %{plug: ItemController, plug_opts: action, verb: verb, path: path})

  defp body(op), do: op.requestBody.content["application/json"].schema
  defp named(op, place), do: for(%{in: ^place} = param <- op.parameters, do: param.name)

  test "a list route takes paging and its schema's plain fields as optional query params" do
    op = operation(:index, :get)

    assert Enum.sort(named(op, "query")) == ["id", "name", "page", "page_size", "size"]
    refute Enum.any?(op.parameters, & &1.required)

    assert %{schema: %{type: "integer", default: 1}} =
             Enum.find(op.parameters, &(&1.name == "page"))
  end

  test "a create's body is what its changeset casts and requires, through local helpers" do
    op = operation(:create, :post)

    assert body(op) == %{
             type: "object",
             required: ["name", "secret"],
             properties: %{
               "name" => %{type: "string"},
               "size" => %{type: "integer"},
               "secret" => %{type: "string"}
             }
           }

    assert op.requestBody.description =~ "a list"
    assert named(op, "header") == ["origin"]
  end

  test "an update requires only what a loaded row has no value for, and leaves out path params" do
    assert %{required: ["secret"], properties: properties} =
             :update |> operation(:put, "/api/item/:id") |> body()

    refute Map.has_key?(properties, "id")
  end

  test "a key is required when every clause needs it; guards give its type" do
    assert body(operation(:move, :post)) == %{
             type: "object",
             required: ["to"],
             properties: %{
               "to" => %{type: "string"},
               "force" => %{type: "boolean"},
               "note" => %{type: "string"},
               "by" => %{type: "string"}
             }
           }
  end

  test "nested or flat fields are both listed, and Authorization is left to the security scheme" do
    op = operation(:sign_in, :post)

    refute Map.has_key?(op, :parameters)

    assert body(op).properties == %{
             "email" => %{type: "string"},
             "user" => %{type: "object", properties: %{"email" => %{type: "string"}}}
           }
  end
end
`;

/** The request reader, beside spec.ex in lib/<app>/swagger, and its test */
const gen_swagger_requests = (appData: AppData) => {
  const { LibDir, AppNameSnake } = appData,
    dir = join(LibDir, "lib", AppNameSnake, "swagger");
  return generateFiles(
    [
      [dir, "source.ex", swagger_source(appData)],
      [dir, "requests.ex", swagger_requests(appData)],
      [join(LibDir, "test", "swagger"), "requests_test.exs", swagger_requests_test(appData)],
    ],
    "gen_swagger_requests",
  );
};

export { gen_swagger_requests };
