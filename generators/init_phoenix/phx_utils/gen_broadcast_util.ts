/**
 * Writes the Broadcast Elixir module: subscribes to a topic and broadcasts each record of a
 * context result as `{event, records}` message, passing the result through.
 *
 * @module generators/init_phoenix/phx_utils/gen_broadcast_util
 * @example
 * ```ts
 * import { gen_broadcast_util } from "@/generators/init_phoenix/phx_utils/gen_broadcast_util";
 * gen_broadcast_util(appData);
 * ```
 */
import { join } from "../../../utils/path";
import { generateFile } from "../../index";
import { AppData } from "../../../readers/get_app_data";

const gen_broadcast_util = async ({ AppNameCamel, LibDir }: AppData) => {
  const utilsPath = join(LibDir || "", "/lib/utils"),
    content = `
defmodule ${AppNameCamel}.Utils.Broadcast do
  @moduledoc """
  PubSub for context results: the records a write returns are broadcast as one \`{event, records}\`
  on the context's topic, and the result passes through unchanged.

  ## Examples

      ${AppNameCamel}.Utils.Broadcast.subscribe("posts")
      Repo.insert(changeset) |> ${AppNameCamel}.Utils.Broadcast.records("posts", :created)
  """
  alias Phoenix.PubSub

  @doc "Subscribes the caller to a topic."
  def subscribe(topic), do: PubSub.subscribe(${AppNameCamel}.PubSub, topic)

  @doc "Unsubscribes the caller from a topic."
  def unsubscribe(topic), do: PubSub.unsubscribe(${AppNameCamel}.PubSub, topic)

  @doc """
  Broadcasts the records a context result holds as one \`{event, records}\` message; returns the
  result. Partial successes broadcast only what succeeded.
  """
  def records({:ok, record} = result, topic, event) when is_struct(record),
    do: tap(result, fn _ -> records([record], topic, event) end)

  def records({status, records, _failed} = result, topic, event)
      when status in [:ok, :partial_success] and is_list(records),
      do: tap(result, fn _ -> records(records, topic, event) end)

  def records(record, topic, event) when is_struct(record),
    do: tap(record, fn _ -> records([record], topic, event) end)

  def records([], _topic, _event), do: []

  def records(records, topic, event) when is_list(records),
    do: tap(records, &PubSub.broadcast(${AppNameCamel}.PubSub, topic, {event, &1}))

  def records(result, _topic, _event), do: result
end
`;

  return generateFile({ dir: utilsPath, filename: "broadcast.ex", content }, "gen_broadcast_util");
};

export { gen_broadcast_util };
