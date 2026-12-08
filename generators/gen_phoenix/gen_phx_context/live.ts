/**
 * The PubSub part of a generated context with `live`: subscribe/unsubscribe for callers (a
 * LiveView, the SSE stream) and the broadcast its create, update and delete functions pipe into.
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

// Piped after a write's result: broadcasts it when the context is live
const broadcast = (dict: StringOnlyMap, event: string) =>
  is_live(dict) ? ` |> broadcast_${dict.genName}(:${event})` : "";

// Bulk delete returns counts, not records: broadcast each requested id
const broadcast_deleted_ids = (dict: StringOnlyMap, result: string) => {
  const { genName, pluralNameSnake, genCamelName } = dict;
  return is_live(dict)
    ? `tap(${result}, fn _ ->
          Enum.each(${pluralNameSnake}, fn ${genName} ->
            id = if is_binary(${genName}), do: ${genName}, else: MapUtil.get(${genName}, :id)
            broadcast_${genName}(%${genCamelName}{id: id}, :deleted)
          end)
        end)`
    : result;
};

const live_pubsub = (dict: StringOnlyMap) => {
  const { genName, pluralNameSnake, genCamelName, AppNameCamel } = dict;
  return is_live(dict)
    ? `
  alias Phoenix.PubSub

  @topic "${pluralNameSnake}"

  @doc """
  Subscribes the caller to ${genName} changes: it receives \`{:created | :updated | :deleted, %${genCamelName}{}}\`.

  ## Examples

      iex> subscribe_${pluralNameSnake}()
      :ok
  """
  def subscribe_${pluralNameSnake}, do: PubSub.subscribe(${AppNameCamel}.PubSub, @topic)

  @doc """
  Stops the caller receiving ${genName} changes.

  ## Examples

      iex> unsubscribe_${pluralNameSnake}()
      :ok
  """
  def unsubscribe_${pluralNameSnake}, do: PubSub.unsubscribe(${AppNameCamel}.PubSub, @topic)

  defp broadcast_${genName}({:ok, %${genCamelName}{} = ${genName}} = result, event),
    do: tap(result, fn _ -> broadcast_${genName}(${genName}, event) end)

  defp broadcast_${genName}(%${genCamelName}{} = ${genName}, event),
    do: tap(${genName}, &PubSub.broadcast(${AppNameCamel}.PubSub, @topic, {event, &1}))

  defp broadcast_${genName}({status, ${pluralNameSnake}, _} = result, event)
       when status in [:ok, :partial_success] and is_list(${pluralNameSnake}),
       do: tap(result, fn _ -> Enum.each(${pluralNameSnake}, &broadcast_${genName}(&1, event)) end)

  defp broadcast_${genName}(result, _event), do: result
`
    : "";
};

export { broadcast, broadcast_deleted_ids, live_pubsub };
