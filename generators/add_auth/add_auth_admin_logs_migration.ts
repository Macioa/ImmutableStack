/**
 * Writes the migration of the admin log, its notices and appeals, with the triggers that keep anyone from rewriting them.
 *
 * @module generators/add_auth/add_auth_admin_logs_migration
 * @example
 * ```ts
 * import { add_auth_admin_logs_migration } from "@/generators/add_auth/add_auth_admin_logs_migration";
 * await add_auth_admin_logs_migration(apiAppData);
 * ```
 */
import { generateFile } from "..";
import { ApiAppData } from "../add_api";
import { migrationFilename } from "./add_auth_migration";

const create_admin_logs = ({
  AppNameCamel,
}: ApiAppData) => `defmodule ${AppNameCamel}.AuthRepo.Migrations.CreateAdminLogs do
  @moduledoc """
  Creates the log of what admins changed for other people, the notices sent about it and the
  appeals against it. Triggers refuse changing or deleting a log entry, deleting an appeal and
  changing one that was decided, so no admin can rewrite what happened. SQLite's INSERT OR REPLACE
  deletes a row without its DELETE trigger, so there an id that is taken is refused too.

  User and account ids are stored without a reference, with their email and name, so deleting an
  account leaves its log alone. Users locked and accounts disabled before this get an entry without
  a known reason, so those can be appealed too; nobody is emailed about them.
  """
  use Ecto.Migration

  import Ecto.Query

  @unknown "No reason recorded"

  defmodule Log do
    @moduledoc false
    use Ecto.Schema

    @primary_key {:id, :binary_id, autogenerate: false}
    schema "admin_logs" do
      field(:actor_role, :string)
      field(:action, :string)
      field(:account_id, :binary_id)
      field(:account_name, :string)
      field(:target_id, :binary_id)
      field(:target_email, :string)
      field(:reason, :string)
      field(:details, :map)
      field(:inserted_at, :utc_datetime_usec)
    end
  end

  defmodule Notice do
    @moduledoc false
    use Ecto.Schema

    @primary_key {:id, :binary_id, autogenerate: false}
    schema "admin_notices" do
      field(:log_id, :binary_id)
      field(:user_id, :binary_id)
      field(:email, :string)
      field(:emailed_at, :utc_datetime_usec)
      field(:attempts, :integer)
      field(:inserted_at, :utc_datetime_usec)
    end
  end

  def change do
    create table(:admin_logs, primary_key: false) do
      add(:id, :binary_id, primary_key: true)
      add(:actor_id, :binary_id)
      add(:actor_email, :string)
      add(:actor_role, :string, null: false)
      add(:action, :string, null: false)
      add(:account_id, :binary_id)
      add(:account_name, :string)
      add(:target_id, :binary_id)
      add(:target_email, :string)
      add(:reason, :text)
      add(:details, :map, null: false)

      timestamps(type: :utc_datetime_usec, updated_at: false)
    end

    create(index(:admin_logs, [:inserted_at]))
    create(index(:admin_logs, [:account_id, :inserted_at]))
    create(index(:admin_logs, [:target_id, :inserted_at]))

    create table(:admin_notices, primary_key: false) do
      add(:id, :binary_id, primary_key: true)
      add(:log_id, references(:admin_logs, type: :binary_id), null: false)
      add(:user_id, :binary_id, null: false)
      add(:email, :string, null: false)
      add(:claimed_at, :utc_datetime_usec)
      add(:emailed_at, :utc_datetime_usec)
      add(:attempts, :integer, null: false, default: 0)
      add(:dismissed_at, :utc_datetime_usec)

      timestamps(type: :utc_datetime_usec, updated_at: false)
    end

    create(unique_index(:admin_notices, [:log_id, :user_id]))
    create(index(:admin_notices, [:user_id, :inserted_at]))

    create(
      index(:admin_notices, [:inserted_at],
        where: "emailed_at IS NULL",
        name: :unsent_admin_notices
      )
    )

    create table(:admin_appeals, primary_key: false) do
      add(:id, :binary_id, primary_key: true)
      add(:log_id, references(:admin_logs, type: :binary_id), null: false)
      add(:account_id, :binary_id)
      add(:user_id, :binary_id, null: false)
      add(:message, :text, null: false)
      add(:status, :string, null: false, default: "open")
      add(:decided_by, :binary_id)
      add(:decision_reason, :text)
      add(:decided_at, :utc_datetime_usec)

      timestamps(type: :utc_datetime_usec, updated_at: false)
    end

    create(
      unique_index(:admin_appeals, [:log_id, :user_id],
        where: "status = 'open'",
        name: :one_open_admin_appeal
      )
    )

    create(index(:admin_appeals, [:account_id, :inserted_at]))
    create(index(:admin_appeals, [:user_id]))

    for {up, down} <- triggers(repo().__adapter__()), do: execute(up, down)
    execute(&log_older_locks/0, fn -> :ok end)
  end

  @kept "admin_logs entries cannot be changed or deleted"
  @decided "a decided admin_appeals row and what it says cannot be changed"
  @undeletable "admin_appeals rows cannot be deleted"
  @rewritten "OLD.status <> 'open' OR NEW.message <> OLD.message OR NEW.log_id <> OLD.log_id OR NEW.user_id <> OLD.user_id"

  defp triggers(Ecto.Adapters.Postgres) do
    [
      refusing("admin_logs_kept", @kept),
      refusing("admin_appeals_kept", @undeletable),
      refusing("admin_appeals_decided", @decided),
      on("admin_logs_kept", "admin_logs", "UPDATE OR DELETE", "FOR EACH ROW"),
      on(
        "admin_logs_not_emptied",
        "admin_logs",
        "TRUNCATE",
        "FOR EACH STATEMENT",
        "admin_logs_kept"
      ),
      on("admin_appeals_kept", "admin_appeals", "DELETE", "FOR EACH ROW"),
      on(
        "admin_appeals_not_emptied",
        "admin_appeals",
        "TRUNCATE",
        "FOR EACH STATEMENT",
        "admin_appeals_kept"
      ),
      on("admin_appeals_decided", "admin_appeals", "UPDATE", "FOR EACH ROW WHEN (#{@rewritten})")
    ]
  end

  defp triggers(_sqlite) do
    [
      abort("admin_logs_not_updated", "UPDATE", "admin_logs", "", @kept),
      abort("admin_logs_not_deleted", "DELETE", "admin_logs", "", @kept),
      abort("admin_logs_not_replaced", "INSERT", "admin_logs", taken("admin_logs"), @kept),
      abort("admin_appeals_not_deleted", "DELETE", "admin_appeals", "", @undeletable),
      abort(
        "admin_appeals_not_replaced",
        "INSERT",
        "admin_appeals",
        taken("admin_appeals"),
        @undeletable
      ),
      abort("admin_appeals_decided", "UPDATE", "admin_appeals", "WHEN #{@rewritten}", @decided)
    ]
  end

  defp taken(table), do: "WHEN EXISTS (SELECT 1 FROM #{table} WHERE id = NEW.id)"

  defp refusing(name, message),
    do:
      {"CREATE FUNCTION #{name}() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION '#{message}'; END; $$ LANGUAGE plpgsql",
       "DROP FUNCTION #{name}()"}

  defp on(name, table, event, each, function \\\\ nil),
    do:
      {"CREATE TRIGGER #{name} BEFORE #{event} ON #{table} #{each} EXECUTE FUNCTION #{function || name}()",
       "DROP TRIGGER #{name} ON #{table}"}

  defp abort(name, event, table, condition, message),
    do:
      {"CREATE TRIGGER #{name} BEFORE #{event} ON #{table} FOR EACH ROW #{condition} BEGIN SELECT RAISE(ABORT, '#{message}'); END",
       "DROP TRIGGER #{name}"}

  defp log_older_locks do
    Enum.each(
      locked_users(),
      &log(%{action: "user_locked", target_id: &1.id, target_email: &1.email}, [&1])
    )

    accounts = accounts()

    accounts
    |> Enum.filter(& &1.disabled_at)
    |> Enum.each(
      &log(
        %{action: "account_disabled", account_id: &1.id, account_name: &1.name},
        people(&1, accounts)
      )
    )
  end

  defp locked_users,
    do:
      repo().all(
        from(u in "users",
          where: not is_nil(u.locked_at),
          select: %{id: type(u.id, :binary_id), email: u.email}
        )
      )

  defp accounts,
    do:
      repo().all(
        from(a in "accounts",
          select: %{
            id: type(a.id, :binary_id),
            parent_id: type(a.parent_account_id, :binary_id),
            name: a.name,
            disabled_at: a.disabled_at
          }
        )
      )

  defp people(account, accounts) do
    ids = MapSet.new([account.id] ++ above(account, accounts) ++ beneath(account, accounts))

    members =
      from(m in "account_members",
        join: u in "users",
        on: u.id == m.user_id,
        select: {type(m.account_id, :binary_id), %{id: type(u.id, :binary_id), email: u.email}}
      )

    owners =
      from(a in "accounts",
        join: u in "users",
        on: u.id == a.owner_id,
        select: {type(a.id, :binary_id), %{id: type(u.id, :binary_id), email: u.email}}
      )

    (repo().all(members) ++ repo().all(owners))
    |> Enum.filter(fn {account_id, _user} -> account_id in ids end)
    |> Enum.map(&elem(&1, 1))
    |> Enum.uniq_by(& &1.id)
  end

  defp above(%{parent_id: nil}, _accounts), do: []

  defp above(%{parent_id: parent_id}, accounts) do
    parent = Enum.find(accounts, &(&1.id == parent_id))
    [parent_id | above(parent, accounts)]
  end

  defp beneath(%{id: id}, accounts),
    do:
      accounts
      |> Enum.filter(&(&1.parent_id == id))
      |> Enum.flat_map(&[&1.id | beneath(&1, accounts)])

  defp log(entry, people) do
    [id, now] = [Ecto.UUID.generate(), DateTime.utc_now()]

    entry =
      Map.merge(entry, %{
        id: id,
        actor_role: "unknown",
        reason: @unknown,
        details: %{},
        inserted_at: now
      })

    repo().insert_all(Log, [entry])

    repo().insert_all(
      Notice,
      Enum.map(
        people,
        &%{
          id: Ecto.UUID.generate(),
          log_id: id,
          user_id: &1.id,
          email: &1.email,
          emailed_at: now,
          attempts: 0,
          inserted_at: now
        }
      )
    )
  end
end
`;

/** Writes the migration, under its existing name when it was generated before */
const add_auth_admin_logs_migration = (appData: ApiAppData) => {
  const { AuthMigrationsDir: dir } = appData;

  return generateFile(
    {
      dir,
      filename: migrationFilename(dir, "create_admin_logs.exs"),
      content: create_admin_logs(appData),
    },
    "add_auth_admin_logs_migration",
  );
};

export { add_auth_admin_logs_migration };
