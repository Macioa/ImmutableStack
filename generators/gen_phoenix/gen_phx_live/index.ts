/**
 * Writes an entity's live modules: `<Entity>Live.Stream`, LiveView's mount and handle_info callbacks
 * for the entity's stream (a LiveView delegates to them), and `<Entity>Live.SSE`, a plug that runs
 * those same callbacks in one process per Server-Sent Events connection and sends each stream change
 * to the React UI as JSON, where LiveView would send a DOM diff.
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

const OPTS: { [op: string]: string } = {
  insert: "",
  insert_at_start: ", at: 0",
  insert_at_end: ", at: -1",
};

// handle_info/2 clauses for the events the genfile handles; the rest leave the socket as it is
const handle_info_clauses = (live: ImmutableLive, entity: string, plural: string, schema: string) => {
  const { created, updated, deleted } = live,
    insert = (event: string, op?: string) =>
      op
        ? `  def handle_info({:${event}, %${schema}{} = ${entity}}, socket),
    do: {:noreply, stream_insert(socket, :${plural}, ${entity}${OPTS[op]})}\n\n`
        : "";

  return (
    insert("created", created) +
    insert("updated", updated) +
    (deleted
      ? `  def handle_info({:deleted, %${schema}{} = ${entity}}, socket),
    do: {:noreply, stream_delete(socket, :${plural}, ${entity})}\n\n`
      : "")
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
  The live behaviour of ${pluralSnake} as LiveView callbacks: \`mount\` streams the ${pluralSnake} as
  \`:${pluralSnake}\`, \`handle_info\` applies each \`${contextName}\` broadcast to that stream. A LiveView
  delegates to them; \`${singleUpperCamel}Live.SSE\` runs the same callbacks for the React UI.

  ## Examples

      defdelegate mount(params, session, socket), to: ${WebModule}.${singleUpperCamel}Live.Stream
      defdelegate handle_info(message, socket), to: ${WebModule}.${singleUpperCamel}Live.Stream
  """
  import Phoenix.LiveView, only: [connected?: 1, stream: 3, stream_insert: 3, stream_insert: 4, stream_delete: 3]

  alias ${AppNameCamel}.${singleUpperCamel}
  alias ${AppNameCamel}.${contextName}

  @doc """
  Streams the ${pluralSnake}, subscribing to changes first (once connected) so none are missed.
  """
  def mount(_params, _session, socket) do
    if connected?(socket), do: ${contextName}.subscribe_${pluralSnake}()
    {:ok, ${pluralSnake}, _page} = ${contextName}.list_${pluralSnake}()
    {:ok, stream(socket, :${pluralSnake}, ${pluralSnake})}
  end

  @doc """
  Applies a \`${contextName}\` broadcast to the \`:${pluralSnake}\` stream.
  """
${handle_info_clauses(live, singleSnake, pluralSnake, singleUpperCamel)}  def handle_info(_message, socket), do: {:noreply, socket}
end
`;
};

const sse_module = (generator: ImmutableGenerator) => {
  const { AppData, generate, name, target } = generator,
    { AppNameCamel } = AppData,
    { WebModule, Api } = target,
    { singleSnake, singleUpperCamel, pluralSnake } = name,
    { name: contextName } = generate.context as ImmutableContext,
    { auth_tags } = generate.live as ImmutableLive,
    signIn = Api === "web" ? "" : `${WebModule}.Plugs.ApiAuth`;

  return `defmodule ${WebModule}.${singleUpperCamel}Live.SSE do
  @moduledoc """
  Runs \`${singleUpperCamel}Live.Stream\`'s LiveView callbacks for the React UI: one process per
  Server-Sent Events connection, like a LiveView process. After each callback it sends the
  \`:${pluralSnake}\` stream's changes as JSON, where LiveView would send a DOM diff.

  ## Examples

      get("/${singleSnake}", ${singleUpperCamel}Live.SSE, []) # in the router's /sse scope
  """
  use Plug.Builder

  alias ${AppNameCamel}.${contextName}
  alias Phoenix.LiveView.LiveStream
  alias Phoenix.LiveView.Socket
  alias ${WebModule}.${singleUpperCamel}JSON
  alias ${WebModule}.${singleUpperCamel}Live.Stream, as: Callbacks

  @keep_alive 20_000

${auth_plug(auth_tags, { signIn })}
  plug(:mount)

  @doc """
  Mounts the callbacks on a connected socket, sends the ${pluralSnake}, then every change until the
  client leaves.
  """
  def mount(conn, _opts) do
    {:ok, socket} = Callbacks.mount(conn.params, %{}, socket())
    %LiveStream{inserts: inserts} = socket.assigns.streams.${pluralSnake}
    ${pluralSnake} = inserts |> Enum.reverse() |> Enum.map(&elem(&1, 2))

    conn
    |> put_resp_header("cache-control", "no-cache")
    |> put_resp_content_type("text/event-stream")
    |> send_chunked(200)
    |> send_ops([%{op: :mount, ${pluralSnake}: ${singleUpperCamel}JSON.transform(${pluralSnake})}], prune(socket))
  end

  # A connected socket as LiveView builds one: this process is the transport, with an empty lifecycle
  defp socket,
    do: %Socket{transport_pid: self(), private: %{lifecycle: %Phoenix.LiveView.Lifecycle{}}}

  defp loop(conn, socket) do
    receive do
      message ->
        {:noreply, socket} = Callbacks.handle_info(message, socket)
        send_ops(conn, ops(socket), prune(socket))
    after
      @keep_alive -> conn |> chunk(": ping\\n\\n") |> continue(conn, socket)
    end
  end

  # The stream's recorded changes, oldest first, as the ops the React live request applies
  defp ops(socket) do
    %LiveStream{inserts: inserts, deletes: deletes} = socket.assigns.streams.${pluralSnake}

    Enum.map(Enum.reverse(deletes), &%{op: :delete, ${singleSnake}: %{id: String.replace_prefix(&1, "${pluralSnake}-", "")}}) ++
      Enum.map(Enum.reverse(inserts), fn {_dom_id, at, ${singleSnake}, _limit, _update_only} ->
        %{op: :insert, ${singleSnake}: ${singleUpperCamel}JSON.transform(${singleSnake}), at: at}
      end)
  end

  # Clears the sent changes, as LiveView does after each render
  defp prune(socket),
    do: update_in(socket.assigns.streams.${pluralSnake}, &LiveStream.prune/1)

  defp send_ops(conn, ops, socket) do
    ops
    |> Enum.reduce_while({:ok, conn}, &send_op/2)
    |> continue(conn, socket)
  end

  defp send_op(payload, {:ok, conn}),
    do: {:cont, chunk(conn, "data: #{Jason.encode!(payload)}\\n\\n")}

  defp send_op(_payload, error), do: {:halt, error}

  # The client went away: unsubscribe (the server may reuse this process) and end the request
  defp continue({:ok, conn}, _conn, socket), do: loop(conn, socket)

  defp continue({:error, _reason}, conn, _socket),
    do: tap(conn, fn _ -> ${contextName}.unsubscribe_${pluralSnake}() end)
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
