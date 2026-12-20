/**
 * Writes an entity's live modules: `<Entity>Live.Stream`, LiveView's mount and handle_info callbacks
 * for the entity's stream (a LiveView delegates to them), and `<Entity>Live.SSE`, a plug that runs
 * those same callbacks for the React UI through the target app's `LiveSSE`, written with them when
 * the app has none (an add_api app starts without it).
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
import { gen_live_sse } from "@/generators/init_phoenix/gen_live_sse";
import { auth_plug } from "@/generators/gen_phoenix/gen_phx_controller";

const OPTS: { [op: string]: string } = {
  insert: "",
  insert_at_start: ", at: 0",
  insert_at_end: ", at: -1",
};

const handled_event_clauses = (live: ImmutableLive, plural: string, schema: string) => {
  const { created, updated, deleted } = live,
    insert = (event: string, op?: string) =>
      op
        ? `  def handle_info({:${event}, [%${schema}{} | _] = ${plural}}, socket),
    do: {:noreply, Enum.reduce(${plural}, socket, &stream_insert(&2, :${plural}, &1${OPTS[op]}))}\n\n`
        : "";

  return (
    insert("created", created) +
    insert("updated", updated) +
    (deleted
      ? `  def handle_info({:deleted, [%${schema}{} | _] = ${plural}}, socket),
    do: {:noreply, Enum.reduce(${plural}, socket, &stream_delete(&2, :${plural}, &1))}\n\n`
      : "")
  );
};

const stream_module = (generator: ImmutableGenerator) => {
  const { AppData, generate, name, target } = generator,
    { AppNameCamel } = AppData,
    { WebModule } = target,
    { singleUpperCamel, pluralSnake } = name,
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
    {:ok, stream(socket, :${pluralSnake}, ${contextName}.all_${pluralSnake}())}
  end

  @doc """
  Applies a \`${contextName}\` broadcast to the \`:${pluralSnake}\` stream.
  """
${handled_event_clauses(live, pluralSnake, singleUpperCamel)}  def handle_info(_message, socket), do: {:noreply, socket}
end
`;
};

const sse_module = (generator: ImmutableGenerator) => {
  const { AppData, generate, name, target } = generator,
    { AppNameCamel } = AppData,
    { WebModule } = target,
    { singleSnake, singleUpperCamel, pluralSnake } = name,
    { name: contextName } = generate.context as ImmutableContext,
    { auth_tags } = generate.live as ImmutableLive;

  return `defmodule ${WebModule}.${singleUpperCamel}Live.SSE do
  @moduledoc """
  Streams \`${singleUpperCamel}Live.Stream\`'s \`:${pluralSnake}\` to the React UI through \`${WebModule}.LiveSSE\`.

  ## Examples

      get("/${singleSnake}", ${singleUpperCamel}Live.SSE, []) # in the router's /sse scope
  """
  use Plug.Builder

  alias ${AppNameCamel}.${contextName}

  alias ${WebModule}.LiveSSE

  alias ${WebModule}.${singleUpperCamel}JSON
  alias ${WebModule}.${singleUpperCamel}Live.Stream, as: Callbacks

${auth_plug(auth_tags)}
  plug(:mount)

  @doc "Sends the ${pluralSnake}, then every change until the client leaves."
  def mount(conn, _opts),
    do: LiveSSE.run(conn, Callbacks, :${pluralSnake}, &${singleUpperCamel}JSON.transform/1, &${contextName}.unsubscribe_${pluralSnake}/0)
end
`;
};

const gen_phx_live = async (generator: ImmutableGenerator) => {
  const { name, target } = generator,
    { WebDir, WebLib } = target,
    { singleSnake } = name,
    dir = join(WebDir || ".", `lib/${WebLib}/live/${singleSnake}_live`);

  return Promise.all([
    gen_live_sse(target),
    generateFile({ dir, filename: "stream.ex", content: stream_module(generator) }, "gen_phx_live"),
    generateFile({ dir, filename: "sse.ex", content: sse_module(generator) }, "gen_phx_live"),
  ]);
};

export { gen_phx_live };
