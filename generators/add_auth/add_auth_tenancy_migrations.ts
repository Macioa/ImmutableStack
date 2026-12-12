/**
 * Writes the migrations that add account members, account access groups and account-limited grants.
 *
 * @module generators/add_auth/add_auth_tenancy_migrations
 * @example
 * ```ts
 * import { add_auth_user_access_rebuild_migration } from "@/generators/add_auth/add_auth_tenancy_migrations";
 * await add_auth_user_access_rebuild_migration(apiAppData);
 * ```
 */
import { join } from "@/utils/path";
import { generateFile } from "..";
import { ApiAppData } from "../add_api";
import { db } from "@/utils/database";
import { migrationFilename } from "./add_auth_migration";

/** Gives grants an id, an account and an expiry */
const add_auth_user_access_rebuild_migration = async ({
  AppDir,
  AppNameSnake,
  AppNameCamel,
  Database,
}: ApiAppData) => {
  const { uuid } = db(Database),
    dir = join(AppDir, `${AppNameSnake}_auth_db/priv/auth_repo/migrations`),
    content = `defmodule ${AppNameCamel}.AuthRepo.Migrations.RebuildUserAccess do
  @moduledoc """
  Gives each grant an id, and an optional account, granter, reason and expiry. Deleting an access
  group now deletes the grants made through it, where it used to turn them into direct ones.

  SQLite cannot alter a primary key or a foreign key, so the table is rebuilt. Exact duplicates
  collapse to one row. A null never equals another null, so each nullable combination has its own
  unique index. Rolling back drops grants limited to an account or a time, so none widens.
  """
  use Ecto.Migration

  def up do
    create table(:user_access_new, primary_key: false) do
      add :id, :uuid,
        primary_key: true,
        null: false,
        default:
          fragment("${uuid}")

      add :user_id, references(:users, type: :uuid, on_delete: :delete_all), null: false

      add :tag_id, references(:access_tags, column: :name, type: :string, on_delete: :delete_all),
        null: false

      add :group_id,
          references(:access_groups, column: :name, type: :string, on_delete: :delete_all)

      add :account_id, references(:accounts, type: :uuid, on_delete: :delete_all)
      add :granted_by, references(:users, type: :uuid, on_delete: :nilify_all)
      add :reason, :text
      add :expires_at, :utc_datetime

      timestamps(type: :utc_datetime)
    end

    execute("""
    INSERT INTO user_access_new (user_id, tag_id, group_id, inserted_at, updated_at)
    SELECT user_id, tag_id, group_id, MIN(inserted_at), MAX(updated_at)
    FROM user_access GROUP BY user_id, tag_id, group_id
    """)

    drop table(:user_access)
    rename table(:user_access_new), to: table(:user_access)

    create index(:user_access, [:user_id])
    create index(:user_access, [:account_id])

    create unique_index(:user_access, [:user_id, :tag_id],
             where: "group_id IS NULL AND account_id IS NULL",
             name: :user_access_direct_global_index
           )

    create unique_index(:user_access, [:user_id, :tag_id, :account_id],
             where: "group_id IS NULL AND account_id IS NOT NULL",
             name: :user_access_direct_account_index
           )

    create unique_index(:user_access, [:user_id, :tag_id, :group_id],
             where: "group_id IS NOT NULL AND account_id IS NULL",
             name: :user_access_group_global_index
           )

    create unique_index(:user_access, [:user_id, :tag_id, :group_id, :account_id],
             where: "group_id IS NOT NULL AND account_id IS NOT NULL",
             name: :user_access_group_account_index
           )
  end

  def down do
    create table(:user_access_old, primary_key: false) do
      add :user_id, references(:users, type: :uuid, on_delete: :delete_all), null: false

      add :tag_id, references(:access_tags, column: :name, type: :string, on_delete: :delete_all),
        null: false

      add :group_id,
          references(:access_groups, column: :name, type: :string, on_delete: :nilify_all)

      timestamps(type: :utc_datetime)
    end

    execute("""
    INSERT INTO user_access_old (user_id, tag_id, group_id, inserted_at, updated_at)
    SELECT user_id, tag_id, group_id, inserted_at, updated_at FROM user_access
    WHERE account_id IS NULL AND expires_at IS NULL
    """)

    drop table(:user_access)
    rename table(:user_access_old), to: table(:user_access)

    create index(:user_access, [:user_id])
    create unique_index(:user_access, [:user_id, :tag_id, :group_id])
  end
end
`;

  return generateFile(
    { dir, filename: migrationFilename(dir, "rebuild_user_access.exs"), content },
    "add_auth_user_access_rebuild_migration",
  );
};

/** Account memberships, with each existing owner as a member */
const add_auth_account_members_migration = async ({
  AppDir,
  AppNameSnake,
  AppNameCamel,
  Database,
}: ApiAppData) => {
  const { uuid } = db(Database),
    dir = join(AppDir, `${AppNameSnake}_auth_db/priv/auth_repo/migrations`),
    content = `defmodule ${AppNameCamel}.AuthRepo.Migrations.CreateAccountMembers do
  @moduledoc "Creates account memberships. Every existing account's owner becomes its first member."
  use Ecto.Migration

  def up do
    create table(:account_members, primary_key: false) do
      add :id, :uuid,
        primary_key: true,
        null: false,
        default:
          fragment("${uuid}")

      add :account_id, references(:accounts, type: :uuid, on_delete: :delete_all), null: false
      add :user_id, references(:users, type: :uuid, on_delete: :delete_all), null: false
      add :role, :string, null: false, default: "member"

      timestamps(type: :utc_datetime)
    end

    create unique_index(:account_members, [:account_id, :user_id])
    create index(:account_members, [:user_id])

    execute("""
    INSERT INTO account_members (account_id, user_id, role, inserted_at, updated_at)
    SELECT id, owner_id, 'owner', inserted_at, updated_at FROM accounts
    """)
  end

  def down, do: drop(table(:account_members))
end
`;

  return generateFile(
    { dir, filename: migrationFilename(dir, "create_account_members.exs"), content },
    "add_auth_account_members_migration",
  );
};

/** Access groups held by every member of an account */
const add_auth_account_access_groups_migration = async ({
  AppDir,
  AppNameSnake,
  AppNameCamel,
  Database,
}: ApiAppData) => {
  const { uuid } = db(Database),
    dir = join(AppDir, `${AppNameSnake}_auth_db/priv/auth_repo/migrations`),
    content = `defmodule ${AppNameCamel}.AuthRepo.Migrations.CreateAccountAccessGroups do
  @moduledoc """
  Creates the access groups every member of an account holds. They replace
  account_access.group_ids, which nothing read.
  """
  use Ecto.Migration

  def change do
    create table(:account_access_groups, primary_key: false) do
      add :id, :uuid,
        primary_key: true,
        null: false,
        default:
          fragment("${uuid}")

      add :account_id, references(:accounts, type: :uuid, on_delete: :delete_all), null: false

      add :group_id,
          references(:access_groups, column: :name, type: :string, on_delete: :delete_all),
          null: false

      timestamps(type: :utc_datetime)
    end

    create unique_index(:account_access_groups, [:account_id, :group_id])

    alter table(:account_access) do
      remove :group_ids, {:array, :string}, null: false, default: []
    end
  end
end
`;

  return generateFile(
    { dir, filename: migrationFilename(dir, "create_account_access_groups.exs"), content },
    "add_auth_account_access_groups_migration",
  );
};

export {
  add_auth_user_access_rebuild_migration,
  add_auth_account_members_migration,
  add_auth_account_access_groups_migration,
};
