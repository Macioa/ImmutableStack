/**
 * Writes the auth migrations (users, OAuth tokens and states, accounts, access control, ithibati), reusing an existing migration's version.
 *
 * @module generators/add_auth/add_auth_migration
 * @example
 * ```ts
 * import { add_auth_migration } from "@/generators/add_auth/add_auth_migration";
 * add_auth_migration(apiAppData);
 * ```
 */
import { existsSync, readdirSync, unlinkSync } from "fs";
import { join } from "../../utils/path";
import { generateFile } from "..";
import { ApiAppData } from "../add_api";
import { db } from "../../utils/database";

const accessTagExecute = (name: string, desc: string) => `execute(
      "INSERT INTO access_tags (name, \\"desc\\", inserted_at, updated_at) VALUES ('${name}', '${desc}', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)",
      "DELETE FROM access_tags WHERE name = '${name}'"
    )`;

const MIGRATION_ORDER = [
  "create_users_auth_tables.exs",
  "create_accounts_table.exs",
  "create_oauth_states.exs",
  "create_oauth_tokens.exs",
  "create_access_control_tables.exs",
  // Ithibati checks the configured invitation table, so it must exist first
  "create_invitations.exs",
  "add_ithibati.exs",
  "add_two_factor_to_users.exs",
  // Refresh token rotation: references users
  "create_session_rotations.exs",
  "add_admin_access_tag.exs",
  // Nested accounts: grants reference accounts, memberships start from the accounts' owners
  "rebuild_user_access.exs",
  "create_account_members.exs",
  "create_account_access_groups.exs",
  "scope_access_to_app_or_account.exs",
  "encrypt_oauth_tokens.exs",
  "create_sign_in_locks.exs",
  "add_allow_email_codes_to_accounts.exs",
  "add_user_lock_and_account_disable.exs",
];

/** Ecto requires unique versions, and users must migrate before tables that reference it */
const migrationVersion = (baseName: string) => {
  const now = new Date(),
    pad = (value: number) => value.toString().padStart(2, "0");
  return (
    now.getUTCFullYear().toString() +
    pad(now.getUTCMonth() + 1) +
    pad(now.getUTCDate()) +
    pad(now.getUTCHours()) +
    pad(now.getUTCMinutes()) +
    pad(MIGRATION_ORDER.indexOf(baseName))
  );
};

const add_auth_migration = async ({ AppDir, AppNameSnake, AppNameCamel, Database }: ApiAppData) => {
  const { citext, uuid } = db(Database),
    dir = join(AppDir || "", `${AppNameSnake}_auth_db/priv/auth_repo/migrations`),
    legacyDir = join(AppDir || "", `${AppNameSnake}/priv/repo/migrations`),
    baseName = "create_users_auth_tables.exs",
    content = `defmodule ${AppNameCamel}.AuthRepo.Migrations.CreateUsersAuthTables do
  @moduledoc """
  Creates the users and tokens tables. Passkey-only accounts have no password, so
  hashed_password is nullable.
  """
  use Ecto.Migration

  def change do
    ${citext}

    create table(:users, primary_key: false) do
      add :id, :uuid, primary_key: true, null: false, default: fragment("${uuid}")
      add :email, :citext, null: false
      add :hashed_password, :string
      add :confirmed_at, :utc_datetime

      timestamps(type: :utc_datetime)
    end

    create unique_index(:users, [:email])

    create table(:users_tokens) do
      add :user_id, references(:users, type: :uuid, on_delete: :delete_all), null: false
      add :token, :binary, null: false
      add :context, :string, null: false
      add :sent_to, :string

      timestamps(type: :utc_datetime, updated_at: false)
    end

    create index(:users_tokens, [:user_id])
    create unique_index(:users_tokens, [:context, :token])
  end
end`;

  let filename = `${migrationVersion(baseName)}_${baseName}`;

  if (existsSync(dir)) {
    const existing = readdirSync(dir).find((name) => name.endsWith(baseName));
    if (existing) {
      filename = existing;
    }
  }

  if (existsSync(legacyDir)) {
    const legacyMigration = readdirSync(legacyDir).find((name) => name.endsWith(baseName));
    if (legacyMigration) {
      unlinkSync(join(legacyDir, legacyMigration));
    }
  }

  return generateFile({ dir, filename, content }, "add_auth_migration");
};

const add_auth_oauth_tokens_migration = async ({
  AppDir,
  AppNameSnake,
  AppNameCamel,
  Database,
}: ApiAppData) => {
  const { uuid } = db(Database),
    dir = join(AppDir || "", `${AppNameSnake}_auth_db/priv/auth_repo/migrations`),
    baseName = "create_oauth_tokens.exs",
    content = `defmodule ${AppNameCamel}.AuthRepo.Migrations.CreateOAuthTokens do
  @moduledoc """
  Creates oauth_tokens. A user may link many OAuth accounts, several from one provider
  too; each provider account belongs to one user.
  """
  use Ecto.Migration

  def change do
    create table(:oauth_tokens, primary_key: false) do
      add :id, :uuid, primary_key: true, null: false, default: fragment("${uuid}")
      add :user_id, references(:users, type: :uuid, on_delete: :delete_all), null: false
      add :provider, :string, null: false
      add :access_token, :text, null: false
      add :refresh_token, :text
      add :expires_at, :utc_datetime
      add :provider_user_id, :string
      add :provider_email, :string

      timestamps(type: :utc_datetime)
    end

    create index(:oauth_tokens, [:user_id])
    create unique_index(:oauth_tokens, [:provider, :provider_user_id])
    create index(:oauth_tokens, [:provider_user_id])
  end
end`;
  let filename = `${migrationVersion(baseName)}_${baseName}`;

  if (existsSync(dir)) {
    const existing = readdirSync(dir).find((name) => name.endsWith(baseName));
    if (existing) {
      filename = existing;
    }
  }

  return generateFile({ dir, filename, content }, "add_auth_oauth_tokens_migration");
};

const add_auth_oauth_states_migration = async ({
  AppDir,
  AppNameSnake,
  AppNameCamel,
}: ApiAppData) => {
  const dir = join(AppDir || "", `${AppNameSnake}_auth_db/priv/auth_repo/migrations`),
    baseName = "create_oauth_states.exs",
    content = `defmodule ${AppNameCamel}.AuthRepo.Migrations.CreateOAuthStates do
  use Ecto.Migration

  def change do
    create table(:oauth_states) do
      add :state, :string, null: false
      add :provider, :string, null: false
      add :expires_at, :utc_datetime, null: false

      timestamps(type: :utc_datetime, updated_at: false)
    end

    create unique_index(:oauth_states, [:state])
    create index(:oauth_states, [:expires_at])
  end
end`;
  let filename = `${migrationVersion(baseName)}_${baseName}`;

  if (existsSync(dir)) {
    const existing = readdirSync(dir).find((name) => name.endsWith(baseName));
    if (existing) {
      filename = existing;
    }
  }

  return generateFile({ dir, filename, content }, "add_auth_oauth_states_migration");
};

const add_auth_accounts_migration = async ({
  AppDir,
  AppNameSnake,
  AppNameCamel,
  Database,
}: ApiAppData) => {
  const { uuid } = db(Database),
    dir = join(AppDir || "", `${AppNameSnake}_auth_db/priv/auth_repo/migrations`),
    baseName = "create_accounts_table.exs",
    content = `defmodule ${AppNameCamel}.AuthRepo.Migrations.CreateAccountsTable do
  use Ecto.Migration

  def change do
    create table(:accounts, primary_key: false) do
      add :id, :uuid, primary_key: true, null: false, default: fragment("${uuid}")
      add :name, :string, null: false
      add :parent_account_id, references(:accounts, type: :uuid, on_delete: :nilify_all)
      add :owner_id, references(:users, type: :uuid, on_delete: :delete_all), null: false
      add :require_2fa, :boolean, null: false, default: false

      timestamps(type: :utc_datetime)
    end

    create index(:accounts, [:owner_id])
    create index(:accounts, [:parent_account_id])
  end
end`;
  let filename = `${migrationVersion(baseName)}_${baseName}`;

  if (existsSync(dir)) {
    const existing = readdirSync(dir).find((name) => name.endsWith(baseName));
    if (existing) {
      filename = existing;
    }
  }

  return generateFile({ dir, filename, content }, "add_auth_accounts_migration");
};

const add_auth_access_control_migration = async ({
  AppDir,
  AppNameSnake,
  AppNameCamel,
}: ApiAppData) => {
  const dir = join(AppDir || "", `${AppNameSnake}_auth_db/priv/auth_repo/migrations`),
    baseName = "create_access_control_tables.exs",
    content = `defmodule ${AppNameCamel}.AuthRepo.Migrations.CreateAccessControlTables do
  @moduledoc """
  Creates the access control tables. A tag and a group may not share a name (tag admin
  and group admin is rejected).
  """
  use Ecto.Migration

  def change do
    create table(:access_tags, primary_key: false) do
      add :name, :string, primary_key: true
      add :desc, :text

      timestamps(type: :utc_datetime)
    end

    create table(:access_groups, primary_key: false) do
      add :name, :string, primary_key: true
      add :desc, :text

      timestamps(type: :utc_datetime)
    end

    create table(:group_tags, primary_key: false) do
      add :group_id, references(:access_groups, column: :name, type: :string, on_delete: :delete_all),
        null: false

      add :tag_id, references(:access_tags, column: :name, type: :string, on_delete: :delete_all),
        null: false

      timestamps(type: :utc_datetime)
    end

    create index(:group_tags, [:group_id])
    create unique_index(:group_tags, [:group_id, :tag_id])

    create table(:user_access, primary_key: false) do
      add :user_id, references(:users, type: :uuid, on_delete: :delete_all), null: false
      add :tag_id, references(:access_tags, column: :name, type: :string, on_delete: :delete_all), null: false
      add :group_id, references(:access_groups, column: :name, type: :string, on_delete: :nilify_all)

      timestamps(type: :utc_datetime)
    end

    create index(:user_access, [:user_id])
    create unique_index(:user_access, [:user_id, :tag_id, :group_id])

    create table(:account_access, primary_key: false) do
      add :account_id, references(:accounts, type: :uuid, on_delete: :delete_all), null: false
      add :tag_id, references(:access_tags, column: :name, type: :string, on_delete: :delete_all), null: false
      add :group_ids, {:array, :string}, null: false, default: []

      timestamps(type: :utc_datetime)
    end

    create index(:account_access, [:account_id])
    create unique_index(:account_access, [:account_id, :tag_id])

    for {table, other} <- [{"access_tags", "access_groups"}, {"access_groups", "access_tags"}],
        {up, down} <- disjoint_name_sql(table, other),
        do: execute(up, down)
  end

  defp disjoint_name_sql(table, other) do
    message = "#{table}.name is already taken in #{other}"

    if repo().__adapter__() == Ecto.Adapters.Postgres do
      fun = "#{table}_name_disjoint"

      [
        {"CREATE FUNCTION #{fun}() RETURNS trigger AS $$ BEGIN IF EXISTS (SELECT 1 FROM #{other} WHERE name = NEW.name) THEN RAISE EXCEPTION '#{message}' USING ERRCODE = 'unique_violation'; END IF; RETURN NEW; END; $$ LANGUAGE plpgsql",
         "DROP FUNCTION #{fun}()"},
        {"CREATE TRIGGER #{fun} BEFORE INSERT OR UPDATE OF name ON #{table} FOR EACH ROW EXECUTE FUNCTION #{fun}()",
         "DROP TRIGGER #{fun} ON #{table}"}
      ]
    else
      Enum.map([{"insert", "INSERT"}, {"update", "UPDATE OF name"}], fn {suffix, event} ->
        trigger = "#{table}_name_disjoint_#{suffix}"

        {"CREATE TRIGGER #{trigger} BEFORE #{event} ON #{table} FOR EACH ROW WHEN EXISTS (SELECT 1 FROM #{other} WHERE name = NEW.name) BEGIN SELECT RAISE(ABORT, '#{message}'); END",
         "DROP TRIGGER #{trigger}"}
      end)
    end
  end
end`;
  let filename = `${migrationVersion(baseName)}_${baseName}`;

  if (existsSync(dir)) {
    const existing = readdirSync(dir).find((name) => name.endsWith(baseName));
    if (existing) {
      filename = existing;
    }
  }

  return generateFile({ dir, filename, content }, "add_auth_access_control_migration");
};

/** Reuses an existing migration's version so regenerating does not add a duplicate */
const migrationFilename = (dir: string, baseName: string) =>
  (existsSync(dir) && readdirSync(dir).find((name) => name.endsWith(baseName))) ||
  `${migrationVersion(baseName)}_${baseName}`;

/** Ithibati's passkey, recovery-code, session, bootstrap, challenge and setup-code tables */
const add_auth_ithibati_migration = async ({ AppDir, AppNameSnake, AppNameCamel }: ApiAppData) => {
  const dir = join(AppDir || "", `${AppNameSnake}_auth_db/priv/auth_repo/migrations`),
    content = `defmodule ${AppNameCamel}.AuthRepo.Migrations.AddIthibati do
  use Ecto.Migration

  def up, do: Ithibati.Migration.up(version: 5)
  def down, do: Ithibati.Migration.down(version: 5)
end
`;

  return generateFile(
    { dir, filename: migrationFilename(dir, "add_ithibati.exs"), content },
    "add_auth_ithibati_migration",
  );
};

/** Invitations plus the access tag that lets a user issue them */
const add_auth_invitations_migration = async ({
  AppDir,
  AppNameSnake,
  AppNameCamel,
}: ApiAppData) => {
  const dir = join(AppDir || "", `${AppNameSnake}_auth_db/priv/auth_repo/migrations`),
    content = `defmodule ${AppNameCamel}.AuthRepo.Migrations.CreateInvitations do
  @moduledoc """
  Creates invitations and the access tag whose holders may invite others.
  """
  use Ecto.Migration

  def change do
    create table(:invitations, primary_key: false) do
      add :id, :binary_id, primary_key: true
      Ithibati.Migration.invitation_columns(version: 5)
      timestamps(type: :utc_datetime_usec)
    end

    Ithibati.Migration.invitation_index(version: 5)

    ${accessTagExecute("invitations", "Invite new users")}
  end
end
`;

  return generateFile(
    { dir, filename: migrationFilename(dir, "create_invitations.exs"), content },
    "add_auth_invitations_migration",
  );
};

/** Two-factor columns: the requirement switch, the authenticator secret and when each method was enabled */
const add_auth_two_factor_migration = async ({
  AppDir,
  AppNameSnake,
  AppNameCamel,
}: ApiAppData) => {
  const dir = join(AppDir || "", `${AppNameSnake}_auth_db/priv/auth_repo/migrations`),
    content = `defmodule ${AppNameCamel}.AuthRepo.Migrations.AddTwoFactorToUsers do
  use Ecto.Migration

  def change do
    alter table(:users) do
      add :two_factor_enabled, :boolean, null: false, default: false
      add :totp_secret, :binary
      add :totp_enabled_at, :utc_datetime
      add :totp_last_used_at, :utc_datetime
      add :email_otp_enabled_at, :utc_datetime
    end
  end
end
`;

  return generateFile(
    { dir, filename: migrationFilename(dir, "add_two_factor_to_users.exs"), content },
    "add_auth_two_factor_migration",
  );
};

/** One row per refresh (session) token digest, grouped by sign-in family (SessionRotation) */
const add_auth_session_rotations_migration = async ({
  AppDir,
  AppNameSnake,
  AppNameCamel,
}: ApiAppData) => {
  const dir = join(AppDir || "", `${AppNameSnake}_auth_db/priv/auth_repo/migrations`),
    content = `defmodule ${AppNameCamel}.AuthRepo.Migrations.CreateSessionRotations do
  @moduledoc """
  Creates session_rotations: one row per refresh (session) token digest. Tokens from one
  sign-in share a family_id; a consumed token that comes back revokes the whole family. The
  family's account_id and account_scope are the account its access tokens are signed for.
  """
  use Ecto.Migration

  def change do
    create table(:session_rotations, primary_key: false) do
      add(:id, :binary_id, primary_key: true)
      add(:token_hash, :binary, null: false)
      add(:family_id, :binary_id, null: false)
      add(:user_id, references(:users, type: :binary_id, on_delete: :delete_all), null: false)
      add(:consumed_at, :utc_datetime_usec)
      add(:account_id, :binary_id)
      add(:account_scope, :string)

      timestamps(type: :utc_datetime_usec, updated_at: false)
    end

    create(unique_index(:session_rotations, [:token_hash]))
    create(index(:session_rotations, [:family_id]))
    create(index(:session_rotations, [:user_id]))
  end
end
`;

  return generateFile(
    { dir, filename: migrationFilename(dir, "create_session_rotations.exs"), content },
    "add_auth_session_rotations_migration",
  );
};

const add_auth_admin_tag_migration = async ({ AppDir, AppNameSnake, AppNameCamel }: ApiAppData) => {
  const dir = join(AppDir || "", `${AppNameSnake}_auth_db/priv/auth_repo/migrations`),
    content = `defmodule ${AppNameCamel}.AuthRepo.Migrations.AddAdminAccessTag do
  use Ecto.Migration

  def change do
    ${accessTagExecute("admin", "Use the admin app")}
  end
end
`;

  return generateFile(
    { dir, filename: migrationFilename(dir, "add_admin_access_tag.exs"), content },
    "add_auth_admin_tag_migration",
  );
};

export {
  migrationFilename,
  add_auth_admin_tag_migration,
  add_auth_session_rotations_migration,
  add_auth_migration,
  add_auth_oauth_tokens_migration,
  add_auth_oauth_states_migration,
  add_auth_accounts_migration,
  add_auth_access_control_migration,
  add_auth_ithibati_migration,
  add_auth_invitations_migration,
  add_auth_two_factor_migration,
};
