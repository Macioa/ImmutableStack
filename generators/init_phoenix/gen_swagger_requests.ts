/**
 * Writes the core app's test of imm_spec_n_swag's request reader (`ImmSpecNSwag.Requests`): the
 * params and headers of a fixture controller, with the app's Paginate and DynamicQuery as the
 * configured pager and schema filter.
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

const swagger_requests_test = ({
  AppNameCamel,
}: Named) => `defmodule ${AppNameCamel}.SwaggerRequestsTest do
  @moduledoc """
  Finds the params and headers of a fixture controller from its source.

  ## Examples

      mix test test/swagger/requests_test.exs
  """
  use ExUnit.Case, async: true

  alias ImmSpecNSwag.Requests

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

    alias ${AppNameCamel}.SwaggerRequestsTest.Item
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

/** The request reader's test, in the core app's test/swagger */
const gen_swagger_requests = ({ LibDir, AppNameCamel }: AppData) =>
  generateFiles(
    [
      [
        join(LibDir, "test", "swagger"),
        "requests_test.exs",
        swagger_requests_test({ AppNameCamel }),
      ],
    ],
    "gen_swagger_requests",
  );

export { gen_swagger_requests };
