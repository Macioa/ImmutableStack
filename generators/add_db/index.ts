/**
 * Writes a database's own umbrella app: mix.exs, application, repo, project files, aspect migrations and DataCase.
 *
 * @module generators/add_db/index
 * @example
 * ```ts
 * import { add_db_repo } from "@/generators/add_db/index";
 * add_db_repo(dbData);
 * ```
 */
import { join } from "@/utils/path";
import { existsSync, readdirSync } from "fs";
import { generateFileOnce } from "@/generators";
import { db } from "@/utils/database";
import { DbAppData, DbAspect } from "@/utils/db_names";

/** The database's own umbrella app: holds its repo, migrations and packages */
const add_db_mix_exs = ({ DbDir, OtpApp, OtpAppCamel, Database, Main, PrivDir }: DbAppData) => {
  const { deps, ectoSql } = db(Database),
    scrivener = Main ? `\n      {:scrivener, "~> 2.7"},\n      {:scrivener_ecto, "~> 3.1"},` : "",
    content = `defmodule ${OtpAppCamel}.MixProject do
  use Mix.Project

  def project do
    [
      app: :${OtpApp},
      version: "0.1.0",
      build_path: "../../_build",
      config_path: "../../config/config.exs",
      deps_path: "../../deps",
      lockfile: "../../mix.lock",
      elixir: "~> 1.17",
      start_permanent: Mix.env() == :prod,
      aliases: aliases(),
      deps: deps()
    ]
  end

  def application, do: [mod: {${OtpAppCamel}.Application, []}, extra_applications: [:logger]]

  defp deps do
    [${scrivener}
      {:ecto_sql, "${ectoSql}"},
      {:postgrex, ">= 0.0.0"},${deps}
      {:jason, "~> 1.2"}
    ]
  end

  defp aliases do
    [
      setup: ["deps.get", "ecto.setup"],
      "ecto.setup": ["ecto.create", "ecto.migrate", "run #{__DIR__}/${PrivDir}/seeds.exs"],
      "ecto.reset": ["ecto.drop", "ecto.setup"],
      "test.db": [
        fn _ -> System.put_env("IMM_TEST_DB", "true") end,
        "ecto.create --quiet",
        "ecto.migrate --quiet",
        "test --include db"
      ]
    ]
  end
end
`;
  return generateFileOnce({ dir: DbDir, filename: "mix.exs", content }, "add_db_mix_exs");
};

const add_db_application = ({ DbDir, OtpApp, OtpAppCamel, Repo }: DbAppData) => {
  const content = `defmodule ${OtpAppCamel}.Application do
  @moduledoc """
  Starts the database app's repo. Apps that use this database depend on its app, so it starts
  first.

  ## Examples

      # Started by OTP from the database app's mix.exs
      Supervisor.which_children(${OtpAppCamel}.Supervisor)

  The supervisor starts the repo. Apps that use this database depend on this app, so it starts
  first, and a release holds it only when one of its components does.

  In test the repo starts only for database tests: config sets start_repo: false, and the
  mix test.db alias sets IMM_TEST_DB=true, so plain mix test never connects to a database.
  """
  use Application

  @impl true
  def start(_type, _args),
    do: Supervisor.start_link(repos(), strategy: :one_for_one, name: ${OtpAppCamel}.Supervisor)

  defp repos do
    start_repo? =
      Application.get_env(:${OtpApp}, :start_repo, true) or System.get_env("IMM_TEST_DB") == "true"

    if start_repo?, do: [${Repo}], else: []
  end
end
`;
  return generateFileOnce(
    { dir: join(DbDir, `lib/${OtpApp}`), filename: "application.ex", content },
    "add_db_application",
  );
};

const add_db_repo = ({
  DbDir,
  AppNameSnake,
  OtpApp,
  Repo,
  RepoFile,
  Database,
  Main,
}: DbAppData) => {
  const { adapter } = db(Database),
    content = `defmodule ${Repo} do
  @moduledoc """
  The Ecto repo for this database: SQLite in dev and test when the project uses SQLite,
  Postgres otherwise.

  ## Examples

      ${Repo}.all(Post)
      ${Repo}.insert(%Post{title: "hello"})
  """
  use Ecto.Repo,
    otp_app: :${OtpApp},
    adapter: ${adapter}
${Main ? "\n  use Scrivener\n" : ""}end
`;
  return generateFileOnce(
    { dir: join(DbDir, `lib/${AppNameSnake}`), filename: RepoFile, content },
    "add_db_repo",
  );
};

const add_db_project_files = ({ DbDir, PrivDir }: DbAppData) =>
  Promise.all([
    generateFileOnce(
      {
        dir: DbDir,
        filename: ".formatter.exs",
        content: `[\n  import_deps: [:ecto, :ecto_sql],\n  subdirectories: ["priv/*/migrations"],\n  inputs: ["*.{ex,exs}", "{config,lib,test}/**/*.{ex,exs}", "priv/*/seeds.exs"]\n]\n`,
      },
      "add_db_formatter",
    ),
    generateFileOnce(
      {
        dir: DbDir,
        filename: ".gitignore",
        content: `/_build/\n/cover/\n/deps/\n/doc/\nerl_crash.dump\n*.ez\n/tmp/\n`,
      },
      "add_db_gitignore",
    ),
    generateFileOnce(
      {
        dir: join(DbDir, PrivDir, "migrations"),
        filename: ".formatter.exs",
        content: `[\n  import_deps: [:ecto_sql],\n  inputs: ["*.exs"]\n]\n`,
      },
      "add_db_migrations_formatter",
    ),
    generateFileOnce(
      {
        dir: join(DbDir, PrivDir),
        filename: "seeds.exs",
        content: `# Script for populating the database. Run it with:\n#\n#     mix run ${PrivDir}/seeds.exs\n`,
      },
      "add_db_seeds",
    ),
  ]).then((files) => files.flat());

const EXTENSIONS: Record<DbAspect, { extension: string; module: string; version: string }> = {
  time_series: { extension: "timescaledb", module: "EnableTimeSeries", version: "20000101000001" },
  vector: { extension: "vector", module: "EnableVector", version: "20000101000002" },
};

/** Writes the migration that enables the aspect's Postgres extension */
const write_aspect_migration = ({ Repo, EnvPrefix }: DbAppData, aspect: DbAspect, dir: string) => {
  const { extension, module, version } = EXTENSIONS[aspect],
    raiseUnlessOptionalTimescaleFallsBackToDateBin =
      aspect === "time_series"
        ? ""
        : `
      ELSE
        RAISE EXCEPTION 'The ${extension} extension is not installed on this database server. Install pgvector on the server, or point this database at a server that has it with ${EnvPrefix}_DATABASE_HOST or ${EnvPrefix}_DATABASE_URL.';`,
    up = `    execute """
    DO $$
    BEGIN
      IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = '${extension}') THEN
        CREATE EXTENSION IF NOT EXISTS ${extension};${raiseUnlessOptionalTimescaleFallsBackToDateBin}
      END IF;
    END
    $$;
    """`,
    content = `defmodule ${Repo}.Migrations.${module} do
  use Ecto.Migration

  def up do
${up}
  end

  def down, do: execute("DROP EXTENSION IF EXISTS ${extension}")
end
`;
  return generateFileOnce(
    { dir, filename: `${version}_enable_${aspect}.exs`, content },
    "add_db_aspect_migration",
  );
};

/** The aspect's Postgres extension, first among the migrations; once per database */
const add_db_aspect_migration = (dbData: DbAppData, aspect: DbAspect) => {
  const { DbDir, PrivDir } = dbData,
    dir = join(DbDir, PrivDir, "migrations"),
    exists = existsSync(dir) && readdirSync(dir).some((f) => f.endsWith(`_enable_${aspect}.exs`));
  if (exists) return Promise.resolve([]);
  return write_aspect_migration(dbData, aspect, dir);
};

const add_db_aspect_migrations = (dbData: DbAppData) =>
  Promise.all(dbData.Aspects.map((aspect) => add_db_aspect_migration(dbData, aspect))).then(
    (files) => files.flat(),
  );

/** The main database's test case, where phx.new would have put it */
const add_db_data_case = ({ LibDir, AppNameCamel, Repo }: DbAppData) => {
  const content = `defmodule ${AppNameCamel}.DataCase do
  @moduledoc """
  The setup for tests that need the data layer.

  Each test runs inside a transaction that is rolled back at its end, so tests
  do not see each other's data. With \`use ${AppNameCamel}.DataCase, async: true\` such
  tests run in parallel on PostgreSQL.
  """

  use ExUnit.CaseTemplate

  using do
    quote do
      @moduletag :db

      alias ${Repo}

      import Ecto
      import Ecto.Changeset
      import Ecto.Query
      import ${AppNameCamel}.DataCase
    end
  end

  setup tags do
    ${AppNameCamel}.DataCase.setup_sandbox(tags)
    :ok
  end

  @doc "Sets up the sandbox based on the test tags."
  def setup_sandbox(tags) do
    pid = Ecto.Adapters.SQL.Sandbox.start_owner!(${Repo}, shared: not tags[:async])
    on_exit(fn -> Ecto.Adapters.SQL.Sandbox.stop_owner(pid) end)
  end

  @doc """
  Turns changeset errors into a map of messages.

      assert {:error, changeset} = Accounts.create_user(%{password: "short"})
      assert "password is too short" in errors_on(changeset).password
  """
  def errors_on(changeset) do
    Ecto.Changeset.traverse_errors(changeset, fn {message, opts} ->
      Regex.replace(~r"%{(\\w+)}", message, fn _, key ->
        opts |> Keyword.get(String.to_existing_atom(key), key) |> to_string()
      end)
    end)
  end
end
`;
  return generateFileOnce(
    { dir: join(LibDir, "test/support"), filename: "data_case.ex", content },
    "add_db_data_case",
  );
};

export {
  add_db_mix_exs,
  add_db_application,
  add_db_repo,
  add_db_project_files,
  add_db_aspect_migrations,
  add_db_data_case,
};
export { add_db_time_series_adapter, add_db_vector_adapter } from "./adapters";
