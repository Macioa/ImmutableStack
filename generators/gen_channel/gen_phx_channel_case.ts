/**
 * Writes the ChannelCase test helper used by channel tests.
 *
 * @module generators/gen_channel/gen_phx_channel_case
 * @example
 * ```ts
 * import { gen_phx_channel_case } from "@/generators/gen_channel/gen_phx_channel_case";
 * gen_phx_channel_case(appData);
 * ```
 */
import { join } from "@/utils/path";
import { AppData } from "@/readers/get_app_data";
import { generateFile } from "@/generators/index";

const gen_phx_channel_case = ({ WebDir, AppNameCamel }: AppData) => {
  const filename = "channel_case.ex",
    dir = join(WebDir, "test/support"),
    content = `defmodule ${AppNameCamel}Web.ChannelCase do
  @moduledoc """
  The test case for the web app's channels. Its tests are tagged :db, and use a sandboxed
  connection, unless \`db: false\` is given.
  """
  use ExUnit.CaseTemplate

  using opts do
    db = Keyword.get(opts, :db, true)

    quote do
      if unquote(db), do: @moduletag(:db)

      import Phoenix.ChannelTest
      import ${AppNameCamel}Web.ChannelCase

      @endpoint ${AppNameCamel}Web.Endpoint
    end
  end

  alias Ecto.Adapters.SQL.Sandbox

  setup tags do
    if tags[:db] do
      pid = Sandbox.start_owner!(${AppNameCamel}.Repo, shared: not tags[:async])
      on_exit(fn -> Sandbox.stop_owner(pid) end)
    end

    :ok
  end
end
`;
  return generateFile({ filename, dir, content }, "gen_phx_channel_case");
};

export { gen_phx_channel_case };
