/**
 * The PubSub part of a generated context with `live`: subscribe/unsubscribe for callers (a
 * LiveView, the SSE stream) and the `Broadcast.records` its create, update and delete pipe into.
 *
 * @module generators/gen_phoenix/gen_phx_context/live
 * @example
 * ```ts
 * import { broadcast, live_pubsub } from "@/generators/gen_phoenix/gen_phx_context/live";
 * `Repo.insert(changeset)${broadcast(dict, "created")}`;
 * ```
 */
import { StringOnlyMap } from "@/utils/map";

const is_live = ({ live }: StringOnlyMap) => live === "true";

const broadcast = (dict: StringOnlyMap, event: string) =>
  is_live(dict) ? ` |> Broadcast.records(@topic, :${event})` : "";

const broadcast_deleted = (dict: StringOnlyMap, deleted: string) =>
  is_live(dict) ? `Broadcast.records(${deleted}, @topic, :deleted)` : `_ = ${deleted}`;

const live_pubsub = (dict: StringOnlyMap) => {
  const { genName, pluralNameSnake, genCamelName, AppNameCamel } = dict;
  return is_live(dict)
    ? `
  alias ${AppNameCamel}.Utils.Broadcast

  @topic "${pluralNameSnake}"

  @doc """
  Subscribes the caller to ${genName} changes: it receives \`{:created | :updated | :deleted, [%${genCamelName}{}]}\`.

  ## Examples

      iex> subscribe_${pluralNameSnake}()
      :ok
  """
  def subscribe_${pluralNameSnake}, do: Broadcast.subscribe(@topic)

  @doc """
  Stops the caller receiving ${genName} changes.

  ## Examples

      iex> unsubscribe_${pluralNameSnake}()
      :ok
  """
  def unsubscribe_${pluralNameSnake}, do: Broadcast.unsubscribe(@topic)

  @doc """
  Every ${genName}, unpaginated and uncounted, for a live stream's mount.

  ## Examples

      iex> all_${pluralNameSnake}()
      [%${genCamelName}{}]
  """
  def all_${pluralNameSnake}, do: Repo.all(${genCamelName})
`
    : "";
};

export { broadcast, broadcast_deleted, live_pubsub };
