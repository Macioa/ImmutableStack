/**
 * Writes the time-series and vector adapter facades for a database app.
 *
 * @module generators/add_db/adapters
 * @example
 * ```ts
 * import { add_db_time_series_adapter } from "@/generators/add_db/adapters";
 * add_db_time_series_adapter(dbData);
 * ```
 */
import { join } from "@/utils/path";
import { generateFileOnce } from "@/generators";
import { DbAppData } from "@/utils/db_names";

/**
 * Adapters live in the core app, once per project: every database with the aspect shares them.
 * The repo comes from the call (repo: MyApp.EventsRepo) or config :my_app, MyApp.TimeSeries, repo:
 */

const IDENT = `  def ident!(table) do
    table = to_string(table)
    if Regex.match?(~r/^[a-z_][a-z0-9_]*$/, table), do: table, else: raise(ArgumentError, "invalid table name: #{inspect(table)}")
  end`;

const facade = (
  app: string,
  camel: string,
  module: string,
  doc: string,
  examples: string,
  callbacks: string,
  calls: string,
) => `defmodule ${camel}.${module} do
  @moduledoc """
${doc}

  Calls go to the adapter set in \`config :${app}, ${camel}.${module}, adapter: ...\`
  (${camel}.${module}.Postgres by default), on the repo set there or passed as \`repo:\`.
  Another store needs only another module with these callbacks.

  ## Examples

${examples}
  """

${callbacks}

${calls}

  defp config, do: Application.get_env(:${app}, __MODULE__, [])
  defp adapter(opts), do: opts[:adapter] || config()[:adapter] || ${camel}.${module}.Postgres

  defp repo(opts),
    do: opts[:repo] || config()[:repo] || raise("No repo for ${camel}.${module}: pass repo: or set config :${app}, ${camel}.${module}, repo:")
end
`;

const add_db_time_series_adapter = ({ LibDir, AppNameSnake, AppNameCamel }: DbAppData) => {
  const dir = join(LibDir, `lib/${AppNameSnake}`),
    api = facade(
      AppNameSnake,
      AppNameCamel,
      "TimeSeries",
      `  Time series rows in a database added with \`immutable -add_db <name> -time_series\`:
  \`time\`, a numeric \`value\` and \`metadata\`, read back in time buckets.`,
      `      alias ${AppNameCamel}.TimeSeries
      TimeSeries.insert_all("readings", [%{time: DateTime.utc_now(), value: 21.5}])
      TimeSeries.bucket("readings", "1 hour", from, to)
      # => [%{bucket: ~U[2026-01-01 00:00:00Z], count: 1, avg: 21.5}]`,
      `  @type row :: %{required(:time) => DateTime.t(), optional(:value) => number(), optional(:metadata) => map()}
  @type bucket :: %{bucket: DateTime.t(), count: non_neg_integer(), avg: float() | nil}

  @callback create_table(repo :: module(), table :: String.t()) :: :ok
  @callback insert_all(repo :: module(), table :: String.t(), rows :: [row()]) :: non_neg_integer()
  @callback bucket(repo :: module(), table :: String.t(), interval :: String.t(), from :: DateTime.t(), to :: DateTime.t()) :: [bucket()]`,
      `  def create_table(table, opts \\\\ []), do: adapter(opts).create_table(repo(opts), table)
  def insert_all(table, rows, opts \\\\ []), do: adapter(opts).insert_all(repo(opts), table, rows)

  @doc ~s[Counts and averages per interval ("1 hour", "15 minutes") from \`from\` up to \`to\`.]
  def bucket(table, interval, from, to, opts \\\\ []), do: adapter(opts).bucket(repo(opts), table, interval, from, to)`,
    ),
    postgres = `defmodule ${AppNameCamel}.TimeSeries.Postgres do
  @moduledoc """
  TimeSeries on Postgres: a TimescaleDB hypertable when the extension is installed,
  a plain indexed table otherwise. Buckets use date_bin (Postgres 14+), so the same
  queries run with or without TimescaleDB. Table names go into the SQL as text, so only
  plain identifiers are accepted.

  ## Examples

      config :${AppNameSnake}, ${AppNameCamel}.TimeSeries, adapter: ${AppNameCamel}.TimeSeries.Postgres, repo: ${AppNameCamel}.MetricsRepo
  """
  @behaviour ${AppNameCamel}.TimeSeries
  alias Ecto.Adapters.SQL

  @impl true
  def create_table(repo, table) do
    t = ident!(table)

    SQL.query!(repo, "CREATE TABLE IF NOT EXISTS #{t} (time timestamptz NOT NULL, value double precision, metadata jsonb NOT NULL DEFAULT '{}')", [])

    if timescale?(repo),
      do: SQL.query!(repo, "SELECT create_hypertable('#{t}', 'time', if_not_exists => TRUE)", []),
      else: SQL.query!(repo, "CREATE INDEX IF NOT EXISTS #{t}_time_idx ON #{t} (time)", [])

    :ok
  end

  @impl true
  def insert_all(repo, table, rows) do
    sql = "INSERT INTO #{ident!(table)} (time, value, metadata) VALUES ($1, $2, $3::text::jsonb)"

    {:ok, count} =
      repo.transaction(fn ->
        Enum.each(rows, &SQL.query!(repo, sql, [&1.time, &1[:value], Jason.encode!(&1[:metadata] || %{})]))
        length(rows)
      end)

    count
  end

  @impl true
  def bucket(repo, table, interval, from, to) do
    %{rows: rows} =
      SQL.query!(
        repo,
        "SELECT date_bin($1::text::interval, time, TIMESTAMPTZ '2000-01-01'), count(*), avg(value) FROM #{ident!(table)} WHERE time >= $2 AND time < $3 GROUP BY 1 ORDER BY 1",
        [interval, from, to]
      )

    Enum.map(rows, fn [bucket, count, avg] -> %{bucket: bucket, count: count, avg: avg} end)
  end

  defp timescale?(repo), do: SQL.query!(repo, "SELECT 1 FROM pg_extension WHERE extname = 'timescaledb'", []).num_rows > 0

${IDENT}
end
`;
  return Promise.all([
    generateFileOnce(
      { dir, filename: "time_series.ex", content: api },
      "add_db_time_series_adapter",
    ),
    generateFileOnce(
      { dir: join(dir, "time_series"), filename: "postgres.ex", content: postgres },
      "add_db_time_series_adapter",
    ),
  ]).then((files) => files.flat());
};

const add_db_vector_adapter = ({ LibDir, AppNameSnake, AppNameCamel }: DbAppData) => {
  const dir = join(LibDir, `lib/${AppNameSnake}`),
    api = facade(
      AppNameSnake,
      AppNameCamel,
      "Vector",
      `  Vectors in a database added with \`immutable -add_db <name> -vector\`: each row an
  \`id\`, its \`embedding\` and \`metadata\`, searched by cosine distance. Turning text into
  vectors (embedding) is a separate step that hands its result here.`,
      `      alias ${AppNameCamel}.Vector
      Vector.upsert("notes", "n1", [0.1, 0.2, 0.3], %{"tenant" => "a"})
      Vector.search("notes", [0.1, 0.2, 0.3], 5, %{"tenant" => "a"})
      # => [%{id: "n1", distance: 0.0, metadata: %{"tenant" => "a"}}]`,
      `  @type hit :: %{id: String.t(), distance: float(), metadata: map()}

  @callback create_table(repo :: module(), table :: String.t(), dimensions :: pos_integer()) :: :ok
  @callback upsert(repo :: module(), table :: String.t(), id :: String.t(), vector :: [number()], metadata :: map()) :: :ok
  @callback search(repo :: module(), table :: String.t(), vector :: [number()], k :: pos_integer(), filter :: map()) :: [hit()]
  @callback delete(repo :: module(), table :: String.t(), id :: String.t()) :: :ok`,
      `  def create_table(table, dimensions, opts \\\\ []), do: adapter(opts).create_table(repo(opts), table, dimensions)
  def upsert(table, id, vector, metadata \\\\ %{}, opts \\\\ []), do: adapter(opts).upsert(repo(opts), table, id, vector, metadata)

  @doc ~s[The \`k\` nearest rows; \`filter\` keeps rows whose metadata contains it (%{"tenant" => "a"}).]
  def search(table, vector, k \\\\ 10, filter \\\\ %{}, opts \\\\ []), do: adapter(opts).search(repo(opts), table, vector, k, filter)

  def delete(table, id, opts \\\\ []), do: adapter(opts).delete(repo(opts), table, id)`,
    ),
    postgres = `defmodule ${AppNameCamel}.Vector.Postgres do
  @moduledoc """
  Vector on Postgres with pgvector: an HNSW index on cosine distance. Vectors travel
  as text ('[1,2,3]') and are cast in SQL, so the repo needs no extra Postgrex types.
  Table names go into the SQL as text too, so only plain identifiers are accepted.

  ## Examples

      config :${AppNameSnake}, ${AppNameCamel}.Vector, adapter: ${AppNameCamel}.Vector.Postgres, repo: ${AppNameCamel}.SearchRepo
  """
  @behaviour ${AppNameCamel}.Vector
  alias Ecto.Adapters.SQL

  @impl true
  def create_table(repo, table, dimensions) when is_integer(dimensions) and dimensions > 0 do
    t = ident!(table)
    SQL.query!(repo, "CREATE TABLE IF NOT EXISTS #{t} (id text PRIMARY KEY, embedding vector(#{dimensions}) NOT NULL, metadata jsonb NOT NULL DEFAULT '{}')", [])
    SQL.query!(repo, "CREATE INDEX IF NOT EXISTS #{t}_embedding_idx ON #{t} USING hnsw (embedding vector_cosine_ops)", [])
    :ok
  end

  @impl true
  def upsert(repo, table, id, vector, metadata) do
    SQL.query!(
      repo,
      "INSERT INTO #{ident!(table)} (id, embedding, metadata) VALUES ($1, $2::text::vector, $3::text::jsonb) ON CONFLICT (id) DO UPDATE SET embedding = EXCLUDED.embedding, metadata = EXCLUDED.metadata",
      [to_string(id), literal(vector), Jason.encode!(metadata)]
    )

    :ok
  end

  @impl true
  def search(repo, table, vector, k, filter) do
    %{rows: rows} =
      SQL.query!(
        repo,
        "SELECT id, embedding <=> $1::text::vector AS distance, metadata FROM #{ident!(table)} WHERE metadata @> $3::text::jsonb ORDER BY distance LIMIT $2",
        [literal(vector), k, Jason.encode!(filter)]
      )

    Enum.map(rows, fn [id, distance, metadata] -> %{id: id, distance: distance, metadata: metadata} end)
  end

  @impl true
  def delete(repo, table, id) do
    SQL.query!(repo, "DELETE FROM #{ident!(table)} WHERE id = $1", [to_string(id)])
    :ok
  end

  defp literal(vector), do: "[" <> Enum.map_join(vector, ",", &to_string(&1 * 1.0)) <> "]"

${IDENT}
end
`;
  return Promise.all([
    generateFileOnce({ dir, filename: "vector.ex", content: api }, "add_db_vector_adapter"),
    generateFileOnce(
      { dir: join(dir, "vector"), filename: "postgres.ex", content: postgres },
      "add_db_vector_adapter",
    ),
  ]).then((files) => files.flat());
};

export { add_db_time_series_adapter, add_db_vector_adapter };
