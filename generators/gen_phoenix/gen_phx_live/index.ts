/**
 * Writes an entity's live modules: `<Entity>Live.Stream`, its mount and handle_info defined once
 * (a LiveView can use it), and `<Entity>Live.SSE`, a plug that runs one process per Server-Sent
 * Events connection on the same Stream, for the React UI.
 *
 * @module generators/gen_phoenix/gen_phx_live/index
 * @example
 * ```ts
 * import { gen_phx_live } from "@/generators/gen_phoenix/gen_phx_live";
 * await gen_phx_live(generator);
 * ```
 */
import { join } from "@/utils/path";
import { generateFile } from "@/generators/index";
import { ImmutableContext, ImmutableGenerator, ImmutableLive } from "@/commands/immutable_gen";
import { auth_plug } from "@/generators/gen_phoenix/gen_phx_controller";

const OPS: { [op: string]: string } = {
  insert: "[]",
  insert_at_start: "[at: 0]",
  insert_at_end: "[at: -1]",
};

// handle_info/1 clauses for the events the genfile handles; the rest are ignored
const handle_info_clauses = (live: ImmutableLive, entity: string, schema: string) => {
  const { created, updated, deleted } = live,
    insert = (event: string, op?: string) =>
      op
        ? `  def handle_info({:${event}, %${schema}{} = ${entity}}), do: {:insert, ${entity}, ${OPS[op]}}\n`
        : "";

  return (
    insert("created", created) +
    insert("updated", updated) +
    (deleted ? `  def handle_info({:deleted, %${schema}{} = ${entity}}), do: {:delete, ${entity}}\n` : "")
  );
};

const stream_module = (generator: ImmutableGenerator) => {
  const { AppData, generate, name, target } = generator,
    { AppNameCamel } = AppData,
    { WebModule } = target,
    { singleSnake, singleUpperCamel, pluralSnake } = name,
    { name: contextName } = generate.context as ImmutableContext,
    live = generate.live as ImmutableLive;

  return `defmodule ${WebModule}.${singleUpperCamel}Live.Stream do
  @moduledoc """
  The live behaviour of ${pluralSnake}, defined once: what \`mount\` loads and what each PubSub
  message does to the \`:${pluralSnake}\` stream. \`${singleUpperCamel}Live.SSE\` sends the ops to the React UI;
  a LiveView applies them with \`stream_insert\` and \`stream_delete\`:

      def mount(_params, _session, socket) do
        {:ok, ${pluralSnake}} = ${singleUpperCamel}Live.Stream.mount(subscribe: connected?(socket))
        {:ok, stream(socket, :${pluralSnake}, ${pluralSnake})}
      end

      def handle_info(message, socket) do
        case ${singleUpperCamel}Live.Stream.handle_info(message) do
          {:insert, ${singleSnake}, opts} -> {:noreply, stream_insert(socket, :${pluralSnake}, ${singleSnake}, opts)}
          {:delete, ${singleSnake}} -> {:noreply, stream_delete(socket, :${pluralSnake}, ${singleSnake})}
          :ignore -> {:noreply, socket}
        end
      end

  ## Examples

      {:ok, ${pluralSnake}} = ${WebModule}.${singleUpperCamel}Live.Stream.mount(subscribe: true)
      ${WebModule}.${singleUpperCamel}Live.Stream.handle_info({:created, ${singleSnake}})
  """
  alias ${AppNameCamel}.${singleUpperCamel}
  alias ${AppNameCamel}.${contextName}

  @doc """
  Loads the ${pluralSnake}, subscribing the caller to changes first so none are missed.
  """
  def mount(opts \\\\ []) do
    if Keyword.get(opts, :subscribe, true), do: ${contextName}.subscribe_${pluralSnake}()
    {:ok, ${pluralSnake}, _page} = ${contextName}.list_${pluralSnake}()
    {:ok, ${pluralSnake}}
  end

  @doc """
  Stops receiving changes. A LiveView never needs it: its process exit unsubscribes it.
  """
  def unmount, do: ${contextName}.unsubscribe_${pluralSnake}()

  @doc """
  Turns a context broadcast into a stream op: \`{:insert, ${singleSnake}, opts}\` or \`{:delete, ${singleSnake}}\`.
  """
${handle_info_clauses(live, singleSnake, singleUpperCamel)}  def handle_info(_message), do: :ignore
end
`;
};

const sse_module = (generator: ImmutableGenerator) => {
  const { generate, name, target } = generator,
    { WebModule, Api } = target,
    { singleSnake, singleUpperCamel, pluralSnake } = name,
    { auth_tags } = generate.live as ImmutableLive,
    signIn = Api === "web" ? "" : `${WebModule}.Plugs.ApiAuth`;

  return `defmodule ${WebModule}.${singleUpperCamel}Live.SSE do
  @moduledoc """
  The React UI's LiveView: one process per Server-Sent Events connection on
  \`${singleUpperCamel}Live.Stream\`. Its \`mount\` sends the ${pluralSnake}; its \`handle_info\` sends each
  stream op as JSON, where a LiveView would patch the DOM.

  ## Examples

      get("/${singleSnake}", ${singleUpperCamel}Live.SSE, []) # in the router's /sse scope
  """
  use Plug.Builder

  alias ${WebModule}.${singleUpperCamel}JSON
  alias ${WebModule}.${singleUpperCamel}Live.Stream, as: LiveStream

  @keep_alive 20_000

${auth_plug(auth_tags, { signIn })}
  plug(:mount)

  @doc """
  Opens the stream, sends the current ${pluralSnake}, then pushes every change until the client leaves.
  """
  def mount(conn, _opts) do
    {:ok, ${pluralSnake}} = LiveStream.mount()

    conn
    |> put_resp_header("cache-control", "no-cache")
    |> put_resp_content_type("text/event-stream")
    |> send_chunked(200)
    |> send_op(%{op: :mount, ${pluralSnake}: ${singleUpperCamel}JSON.transform(${pluralSnake})})
  end

  defp loop(conn) do
    receive do
      message -> message |> LiveStream.handle_info() |> handle_info(conn)
    after
      @keep_alive -> conn |> chunk(": ping\\n\\n") |> continue(conn)
    end
  end

  defp handle_info({:insert, ${singleSnake}, opts}, conn),
    do: send_op(conn, %{op: :insert, ${singleSnake}: ${singleUpperCamel}JSON.transform(${singleSnake}), at: opts[:at]})

  defp handle_info({:delete, ${singleSnake}}, conn),
    do: send_op(conn, %{op: :delete, ${singleSnake}: ${singleUpperCamel}JSON.transform(${singleSnake})})

  defp handle_info(:ignore, conn), do: loop(conn)

  defp send_op(conn, payload),
    do: conn |> chunk("data: #{Jason.encode!(payload)}\\n\\n") |> continue(conn)

  # The client went away: unsubscribe (the server may reuse this process) and end the request
  defp continue({:ok, conn}, _conn), do: loop(conn)
  defp continue({:error, _reason}, conn), do: tap(conn, fn _ -> LiveStream.unmount() end)
end
`;
};

const gen_phx_live = async (generator: ImmutableGenerator) => {
  const { name, target } = generator,
    { WebDir, WebLib } = target,
    { singleSnake } = name,
    dir = join(WebDir || ".", `lib/${WebLib}/live/${singleSnake}_live`);

  return Promise.all([
    generateFile({ dir, filename: "stream.ex", content: stream_module(generator) }, "gen_phx_live"),
    generateFile({ dir, filename: "sse.ex", content: sse_module(generator) }, "gen_phx_live"),
  ]);
};

export { gen_phx_live };
