/**
 * Writes the DeclareAuth Elixir module: @auth on controller actions, collected into __auth__/0.
 *
 * @module generators/init_phoenix/phx_utils/gen_declare_auth_util
 * @example
 * ```ts
 * import { gen_declare_auth_util } from "@/generators/init_phoenix/phx_utils/gen_declare_auth_util";
 * gen_declare_auth_util(appData);
 * ```
 */
import { join } from "../../../utils/path";
import { generateFile } from "../../index";
import { AppData } from "../../../readers/get_app_data";

const gen_declare_auth_util = async ({ AppNameCamel, LibDir }: AppData) => {
  const dir = join(LibDir || "", "/lib/utils"),
    content = `defmodule ${AppNameCamel}.Utils.DeclareAuth do
  @moduledoc """
  Declares who may call each controller action. Put \`@auth\` above an action's first clause; the
  declarations are kept in \`__auth__/0\` as \`%{action => auth}\`, for docs such as Swagger.

  \`@auth\` says what the route's pipeline and plugs already enforce. It does not enforce anything.

  | \`@auth\` | Who may call |
  | --- | --- |
  | \`:public\` | anyone |
  | \`:user\` | any signed-in user |
  | \`access: ["x"]\` | a user holding the tag or group x (\`AuthWeb.Plugs.RequireAccess\` options) |
  | \`access: [tag: :x], owner: [account: {Row, :account_id}]\` | access held in the account that owns the row |
  | \`owner: [account: :current]\` | the selected account |
  | \`owner: [account: :list], filter: :access\` | every owner the user reaches; the action filters rows |
  | \`role: :admin, owner: [account: {:param, "id"}]\` | the account's admins, checked in the action |

  ## Examples

      defmodule MyAppWeb.NoteController do
        use MyAppWeb, :controller
        use ${AppNameCamel}.Utils.DeclareAuth

        @auth access: [tag: "notes:read"], owner: [account: {Note, :account_id}]
        def show(conn, %{"id" => id}), do: ...
      end

      MyAppWeb.NoteController.__auth__()
      # => %{show: [access: [tag: "notes:read"], owner: [account: {Note, :account_id}]]}
  """

  @typedoc "Where the owner of the data is found, as \`RequireAccess\`'s \`through:\` names it."
  @type owner_source ::
          {module(), atom() | [atom()]} | {:param, String.t()} | atom() | :current | :list

  @type owner :: [account: owner_source(), member: owner_source()]

  @typedoc "\`RequireAccess\` options: tag or group names, or tag:/group:/tags:/groups: lists."
  @type access :: [String.t() | atom()] | keyword()

  @type role :: :member | :admin | :owner

  @type requirement :: [
          access: access(),
          owner: owner(),
          role: role(),
          filter: :access
        ]

  @type t :: :public | :user | requirement()

  @doc false
  defmacro __using__(_opts) do
    quote do
      Module.register_attribute(__MODULE__, :auth, [])
      Module.register_attribute(__MODULE__, :auth_declared, accumulate: true)
      @on_definition ${AppNameCamel}.Utils.DeclareAuth
      @before_compile ${AppNameCamel}.Utils.DeclareAuth
    end
  end

  @doc false
  @spec __on_definition__(Macro.Env.t(), atom(), atom(), list(), list(), term()) :: :ok
  def __on_definition__(%{module: module}, :def, name, _args, _guards, _body),
    do: module |> Module.get_attribute(:auth) |> declare(module, name)

  def __on_definition__(_env, _kind, _name, _args, _guards, _body), do: :ok

  @doc false
  defmacro __before_compile__(%{module: module}) do
    declared = module |> Module.get_attribute(:auth_declared) |> Map.new()

    quote do
      @doc "Each action's declared auth requirement, from its \`@auth\`."
      @spec __auth__() :: %{atom() => ${AppNameCamel}.Utils.DeclareAuth.t()}
      def __auth__, do: unquote(Macro.escape(declared))
    end
  end

  @spec declare(t() | nil, module(), atom()) :: :ok
  defp declare(nil, _module, _name), do: :ok

  defp declare(auth, module, name) do
    Module.put_attribute(module, :auth_declared, {name, auth})
    Module.delete_attribute(module, :auth)
    :ok
  end
end
`;

  return generateFile(
    { filename: "declare_auth.ex", dir, content },
    "gen_declare_auth_util",
  );
};

export { gen_declare_auth_util };
