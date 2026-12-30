/**
 * Writes <App>.AssetStream, private and versioned file downloads on imm_asset_stream_ex: its Waffle
 * definition, the catalog that keeps every version in the main database, and the web app's auth and
 * token adapters for a project without sign-in (add_auth adds its own). gen_asset_stream_migration
 * comes after add_db, which makes the app that holds it.
 *
 * @module generators/init_phoenix/gen_asset_stream
 * @example
 * ```ts
 * import { gen_asset_stream } from "@/generators/init_phoenix/gen_asset_stream";
 * await gen_asset_stream(appData);
 * ```
 */
import { join } from "@/utils/path";
import { mainMigrationDir } from "@/utils/db_names";
import { migration_timestamp } from "@/utils/migration_timestamp";
import { generateFile, generateFiles } from "@/generators/index";
import { gen_category_keys, KeyCategory } from "@/generators/init_configs/gen_keys";
import { AppData } from "@/readers/get_app_data";

const assetStream = ({
  AppNameSnake,
  AppNameCamel,
}: AppData) => `defmodule ${AppNameCamel}.AssetStream do
  @moduledoc """
  Private, versioned file downloads (imm_asset_stream_ex). Its options are in config/config.exs, and
  config/runtime.exs chooses where the files are: S3 once ASSET_BUCKET is set, else local disk.

  A file that is not public and has no owner, tags or groups can't be read by anyone.

  ## Examples

      {:ok, asset} = ${AppNameCamel}.AssetStream.store("logo", "/tmp/logo.png", public: true)
      {:ok, asset} = ${AppNameCamel}.AssetStream.store("report-42", "/tmp/report.pdf", owner: {:user, user.id})
      {:ok, count} = ${AppNameCamel}.AssetStream.prune()
  """
  use ImmAssetStream, otp_app: :${AppNameSnake}
end
`;

const definition = ({
  AppNameCamel,
}: AppData) => `defmodule ${AppNameCamel}.AssetStream.Definition do
  @moduledoc """
  Which variants of a file are stored, and where (Waffle). Every version gets a folder of its own.

  ## Examples

      # Images that also need a small copy
      @versions [:original, :thumb]

      def transform(:thumb, _file), do: {:magick, "-thumbnail 200x200"}
  """
  use Waffle.Definition
  use ImmAssetStream.Definition, prefix: "assets"

  @versions [:original]
end
`;

const revision = ({ AppNameCamel }: AppData) => `defmodule ${AppNameCamel}.AssetStream.Revision do
  @moduledoc """
  One stored version of an asset: who may read it, and its files by variant. The current version of an
  asset is the one without \`replaced_at\`.

  ## Examples

      asset |> Revision.changeset() |> ${AppNameCamel}.Repo.insert()
      Revision.to_asset(revision)
      # => %ImmAssetStream.Asset{id: "report-42", owner: {:user, id}}
  """
  use Ecto.Schema

  import Ecto.Changeset

  alias ImmAssetStream.Asset

  @file_fields [:key, :etag, :size, :content_type, :encoding]
  @fields [:revision, :asset_id, :bucket, :files, :owner_type, :owner_id, :tags, :groups, :public]

  @primary_key {:revision, :string, autogenerate: false}

  schema "asset_revisions" do
    field(:asset_id, :string)
    field(:bucket, :string)
    field(:files, :map, default: %{})
    field(:owner_type, Ecto.Enum, values: [:user, :account])
    field(:owner_id, :string)
    field(:tags, {:array, :string}, default: [])
    field(:groups, {:array, :string}, default: [])
    field(:public, :boolean, default: false)
    field(:replaced_at, :utc_datetime_usec)

    timestamps(type: :utc_datetime_usec, updated_at: false)
  end

  @doc "A new row for an asset."
  def changeset(%Asset{} = asset) do
    {owner_type, owner_id} = asset.owner || {nil, nil}

    attrs =
      asset
      |> Map.from_struct()
      |> Map.merge(%{asset_id: asset.id, owner_type: owner_type, owner_id: owner_id})

    %__MODULE__{}
    |> cast(attrs, @fields)
    |> validate_required([:revision, :asset_id, :files])
    |> unique_constraint(:asset_id, name: :asset_revisions_current_index)
  end

  @doc "The library's asset for a row."
  def to_asset(%__MODULE__{} = row) do
    %Asset{
      id: row.asset_id,
      revision: row.revision,
      bucket: row.bucket,
      files: Map.new(row.files, fn {variant, file} -> {variant, file_info(file)} end),
      owner: if(row.owner_type, do: {row.owner_type, row.owner_id}),
      tags: row.tags,
      groups: row.groups,
      public: row.public,
      replaced_at: row.replaced_at
    }
  end

  defp file_info(file), do: Map.new(@file_fields, &{&1, file[to_string(&1)]})
end
`;

const catalog = ({ AppNameCamel }: AppData) => `defmodule ${AppNameCamel}.AssetStream.Catalog do
  @moduledoc """
  Keeps every version of the stored assets in the main database.

  ## Examples

      {:ok, asset} = ${AppNameCamel}.AssetStream.Catalog.fetch("report-42", :current)
  """
  @behaviour ImmAssetStream.Catalog

  import Ecto.Query

  alias ${AppNameCamel}.AssetStream.Revision
  alias ${AppNameCamel}.Repo

  @impl true
  def fetch(id, :current), do: id |> current() |> Repo.one() |> found()

  def fetch(id, revision),
    do: Revision |> Repo.get_by(asset_id: id, revision: revision) |> found()

  @impl true
  def commit(asset) do
    Repo.transaction(fn ->
      asset.id |> current() |> Repo.update_all(set: [replaced_at: DateTime.utc_now()])

      case asset |> Revision.changeset() |> Repo.insert() do
        {:ok, _row} -> asset
        {:error, changeset} -> Repo.rollback(changeset)
      end
    end)
  end

  @impl true
  def expired(before) do
    from(r in Revision, where: r.replaced_at < ^before)
    |> Repo.all()
    |> Enum.map(&Revision.to_asset/1)
  end

  @impl true
  def forget(asset) do
    from(r in Revision, where: r.revision == ^asset.revision) |> Repo.delete_all()
    :ok
  end

  defp current(id), do: from(r in Revision, where: r.asset_id == ^id and is_nil(r.replaced_at))

  defp found(nil), do: :error
  defp found(row), do: {:ok, Revision.to_asset(row)}
end
`;

const webAuth = ({
  AppNameSnake,
  AppNameCamel,
}: AppData) => `defmodule ${AppNameCamel}Web.AssetStream.Auth do
  @moduledoc """
  Who may read an asset while the project has no sign-in: anyone reads a public one, and nobody any
  other. \`immutable -add_auth\` names its own module in config/config.exs instead.

  ## Examples

      config :${AppNameSnake}, ${AppNameCamel}.AssetStream, auth: ${AppNameCamel}Web.AssetStream.Auth
  """
  @behaviour ImmAssetStream.Auth

  @impl true
  def subject(_conn), do: :error

  @impl true
  def load(_id), do: :error

  @impl true
  def allowed?(_subject, asset), do: asset.public
end
`;

const webToken = ({
  AppNameSnake,
  AppNameCamel,
}: AppData) => `defmodule ${AppNameCamel}Web.AssetStream.Token do
  @moduledoc """
  Signs what opens one file for a few minutes, with Phoenix.Token and the endpoint's secret.
  \`immutable -add_auth\` names its own module in config/config.exs instead.

  ## Examples

      config :${AppNameSnake}, ${AppNameCamel}.AssetStream, token: ${AppNameCamel}Web.AssetStream.Token
  """
  @behaviour ImmAssetStream.Token

  alias ${AppNameCamel}Web.Endpoint

  @salt "asset stream"

  @impl true
  def sign(claims, ttl) do
    expires_at = DateTime.add(DateTime.utc_now(), ttl, :second)
    {:ok, Phoenix.Token.sign(Endpoint, @salt, claims, max_age: ttl), expires_at}
  end

  @impl true
  def verify(token), do: Phoenix.Token.verify(Endpoint, @salt, token)
end
`;

const migration = ({
  AppNameCamel,
}: AppData) => `defmodule ${AppNameCamel}.Repo.Migrations.CreateAssetRevisions do
  @moduledoc false
  use Ecto.Migration

  def change do
    create table(:asset_revisions, primary_key: false) do
      add(:revision, :string, primary_key: true)
      add(:asset_id, :string, null: false)
      add(:bucket, :string)
      add(:files, :map, null: false)
      add(:owner_type, :string)
      add(:owner_id, :string)
      add(:tags, {:array, :string}, null: false, default: [])
      add(:groups, {:array, :string}, null: false, default: [])
      add(:public, :boolean, null: false, default: false)
      add(:replaced_at, :utc_datetime_usec)

      timestamps(type: :utc_datetime_usec, updated_at: false)
    end

    create(index(:asset_revisions, [:replaced_at]))

    create(
      unique_index(:asset_revisions, [:asset_id],
        where: "replaced_at IS NULL",
        name: :asset_revisions_current_index
      )
    )
  end
end
`;

const coreTest = ({ AppNameCamel }: AppData) => `defmodule ${AppNameCamel}.AssetStreamTest do
  use ${AppNameCamel}.DataCase

  alias ${AppNameCamel}.AssetStream
  alias ${AppNameCamel}.AssetStream.{Catalog, Revision}

  defp store!(id, content, opts) do
    path = Path.join(System.tmp_dir!(), "#{Ecto.UUID.generate()}.txt")
    File.write!(path, content)
    on_exit(fn -> File.rm(path) end)

    {:ok, asset} = AssetStream.store(id, path, opts)
    asset
  end

  test "keeps every field of a stored asset" do
    asset =
      store!("report", "one", owner: {:account, "6f1c"}, tags: ["reports"], groups: ["g1"])

    assert Catalog.fetch("report", :current) == {:ok, asset}
    assert Catalog.fetch("report", asset.revision) == {:ok, asset}
    assert Catalog.fetch("report", "missing") == :error
    assert Catalog.fetch("missing", :current) == :error
  end

  test "a new version replaces the current one and keeps the old one" do
    first = store!("report", "one", public: true)
    second = store!("report", "two", public: true)

    assert {:ok, %{revision: current}} = Catalog.fetch("report", :current)
    assert current == second.revision
    assert {:ok, %{replaced_at: %DateTime{}}} = Catalog.fetch("report", first.revision)
  end

  test "a failed commit changes nothing" do
    first = store!("report", "one", public: true)

    assert {:error, _changeset} = Catalog.commit(%{first | revision: nil})
    assert Catalog.fetch("report", :current) == {:ok, first}
  end

  test "prune deletes old replaced versions and never the current one" do
    first = store!("report", "one", public: true)
    second = store!("report", "two", public: true)

    Repo.update_all(from(r in Revision, where: r.revision == ^first.revision),
      set: [replaced_at: DateTime.add(DateTime.utc_now(), -30, :day)]
    )

    assert {:ok, 1} = AssetStream.prune()
    assert Catalog.fetch("report", first.revision) == :error
    assert Catalog.fetch("report", :current) == {:ok, second}
  end
end
`;

const webTest = ({ AppNameCamel }: AppData) => `defmodule ${AppNameCamel}Web.AssetStreamTest do
  use ${AppNameCamel}Web.ConnCase

  alias ${AppNameCamel}.AssetStream

  defp store!(id, opts) do
    path = Path.join(System.tmp_dir!(), "#{Ecto.UUID.generate()}.txt")
    File.write!(path, "hello")
    on_exit(fn -> File.rm(path) end)

    {:ok, _asset} = AssetStream.store(id, path, opts)
    id
  end

  defp with_token(conn, token), do: put_req_header(conn, "authorization", "Bearer #{token}")

  test "a granted file is downloaded whole or from where it stopped", %{conn: conn} do
    {:ok, grant} = "logo" |> store!(public: true) |> AssetStream.grant(nil)

    assert %{via: "server", url: "/assets/stream", size: 5} =
             Map.update!(grant, :via, &to_string/1)

    whole = conn |> with_token(grant.token) |> get("/assets/stream")
    assert response(whole, 200) == "hello"
    assert get_resp_header(whole, "etag") == [grant.etag]

    rest =
      conn
      |> with_token(grant.token)
      |> put_req_header("range", "bytes=2-")
      |> put_req_header("if-match", grant.etag)
      |> get("/assets/stream")

    assert response(rest, 206) == "llo"
  end

  test "a private file needs a sign-in, and a download a token", %{conn: conn} do
    id = store!("report", owner: {:user, Ecto.UUID.generate()})

    assert conn
           |> put_req_header("content-type", "application/json")
           |> post("/api/assets/grants", Jason.encode!(%{asset_id: id}))
           |> json_response(401)

    assert conn |> get("/assets/stream") |> json_response(401)
    assert conn |> with_token("nope") |> get("/assets/stream") |> json_response(401)

    assert conn
           |> with_token("nope")
           |> post("/assets/verify", %{token: "x"})
           |> json_response(401)
  end

  test "a page on another origin may resume a download", %{conn: conn} do
    [origin | _rest] = ${AppNameCamel}Web.Endpoint.cors_origins()

    conn =
      conn
      |> put_req_header("origin", origin)
      |> put_req_header("access-control-request-method", "GET")
      |> options("/assets/stream")

    assert [allowed] = get_resp_header(conn, "access-control-allow-headers")
    assert allowed =~ "Range" and allowed =~ "If-Match"
    assert [exposed] = get_resp_header(conn, "access-control-expose-headers")
    assert exposed =~ "ETag" and exposed =~ "Content-Range"
  end
end
`;

const ASSET_KEYS: KeyCategory = {
  category: "assets",
  title: "Asset file",
  groups: () => [
    {
      group: "asset",
      comment: [
        "Where AssetStream keeps files: a private S3 bucket, or without one the folder dir on this",
        "computer. edge_url and edge_secret send downloads through the edge function that",
        "`mix imm_asset_stream.gen.edge` writes.",
      ],
      keys: [
        ["bucket", ""],
        ["dir", ""],
        ["edge_url", ""],
        ["edge_secret", ""],
      ],
    },
    {
      group: "aws",
      comment: [
        "Not needed on a server whose role may use the bucket. The region defaults to us-east-1.",
      ],
      keys: [
        ["access_key_id", ""],
        ["secret_access_key", ""],
        ["region", ""],
      ],
    },
  ],
};

const gen_asset_stream = async (appData: AppData) => {
  const { AppDir, LibDir, AppNameSnake } = appData,
    coreDir = join(LibDir, `lib/${AppNameSnake}`),
    webDir = join(AppDir, `${AppNameSnake}_web`),
    webLibDir = join(webDir, `lib/${AppNameSnake}_web/asset_stream`),
    files = await generateFiles(
      [
        [coreDir, "asset_stream.ex", assetStream(appData)],
        [join(coreDir, "asset_stream"), "definition.ex", definition(appData)],
        [join(coreDir, "asset_stream"), "revision.ex", revision(appData)],
        [join(coreDir, "asset_stream"), "catalog.ex", catalog(appData)],
        [webLibDir, "auth.ex", webAuth(appData)],
        [webLibDir, "token.ex", webToken(appData)],
        [join(LibDir, "test"), "asset_stream_test.exs", coreTest(appData)],
        [join(webDir, `test/${AppNameSnake}_web`), "asset_stream_test.exs", webTest(appData)],
      ],
      "gen_asset_stream",
    ),
    keys = await gen_category_keys(appData, ASSET_KEYS);

  return [...files.flat(), ...keys.flat()];
};

/** The table of versions, in the main database's app */
const gen_asset_stream_migration = (appData: AppData) =>
  generateFile(
    {
      dir: mainMigrationDir(appData),
      filename: `${migration_timestamp()}_create_asset_revisions.exs`,
      content: migration(appData),
    },
    "gen_asset_stream_migration",
  );

export { gen_asset_stream, gen_asset_stream_migration };
