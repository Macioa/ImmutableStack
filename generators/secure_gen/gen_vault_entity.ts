/**
 * Writes one secure kind's Elixir side: its schema (every field Vault.Encrypted), its create-table
 * migration, its vault context (owner-scoped reads and writes, server-side validation of the same
 * declarative rules the iframe checks) and the context's test.
 *
 * @module generators/secure_gen/gen_vault_entity
 * @example
 * ```ts
 * import { gen_vault_entity } from "@/generators/secure_gen/gen_vault_entity";
 * await gen_vault_entity(secureGenerator);
 * ```
 */
import { existsSync, readdirSync } from "fs";
import { join } from "@/utils/path";
import { generateFile, generateFileOnce } from "@/generators/index";
import type { SecureGenerator, SecureValidation } from "@/readers/secure_genfile";
import { kindsDir, vaultDir, vaultTestDir, contextModule } from "./gen_vault_core";

const schemaModule = ({ AppData, generate }: SecureGenerator) =>
  `${AppData.AppNameCamel}.Vault.${generate.schema}`;

const timestamp = () => new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);

/** Quotes a value as an Elixir string literal, so rule values from the genfile never break out of the generated code. */
const exString = (value: string) => JSON.stringify(value).replace(/#\{/g, "\\#{");

const schema = (generator: SecureGenerator) => {
  const { fields, generate } = generator,
    fieldLines = fields.map(
      (f) => `    field :${f}, ${generator.AppData.AppNameCamel}.Vault.Encrypted, redact: true`,
    );
  return `defmodule ${schemaModule(generator)} do
  @moduledoc """
  Secret ${generate.databaseTable}: every field is encrypted at rest and redacted from inspect.

  ## Examples

      # Written and read by the kind's vault context; never through a form
      %${schemaModule(generator)}{user_id: user_id} |> Repo.insert()
  """
  use Ecto.Schema

  @primary_key {:id, :binary_id, autogenerate: true}
  schema "${generate.databaseTable}" do
    field :user_id, :string
${fieldLines.join("\n")}

    timestamps(type: :utc_datetime)
  end
end
`;
};

const migration = (generator: SecureGenerator) => {
  const { fields, generate, target } = generator,
    migrationModule = `${target.Db.Repo}.Migrations.Create${generator.name.pluralUpperCamel}`;
  return `defmodule ${migrationModule} do
  use Ecto.Migration

  def change do
    create table(:${generate.databaseTable}, primary_key: false) do
      add :id, :binary_id, primary_key: true
      add :user_id, :string, null: false
${fields.map((f) => `      add :${f}, :binary`).join("\n")}

      timestamps(type: :utc_datetime)
    end

    create index(:${generate.databaseTable}, [:user_id])
  end
end
`;
};

/** The genfile's declarative rules, enforced again on the server, since the iframe check is only advisory. */
const fieldValidation = (field: string, rule: SecureValidation = {}) => {
  const { required, minLength, maxLength, pattern, patternFlags, errorMessage } = rule,
    flags = (patternFlags || "").replace(/[^imsu]/g, ""),
    lengths = [
      Number.isInteger(minLength) && (minLength as number) > 0 ? `min: ${minLength}` : "",
      `max: ${Number.isInteger(maxLength) && (maxLength as number) > 0 ? maxLength : 65536}`,
    ].filter(Boolean),
    lines = [
      required ? `|> validate_required([:${field}])` : "",
      `|> validate_length(:${field}, ${lengths.join(", ")})`,
      pattern
        ? `|> validate_format(:${field}, Regex.compile!(${exString(pattern)}, ${exString(flags)}), message: ${exString(errorMessage || "has invalid format")})`
        : "",
    ].filter(Boolean);
  return `  defp validate_field(changeset, "${field}") do
    changeset
    ${lines.join("\n    ")}
  end`;
};

const context = (generator: SecureGenerator) => {
  const { fields, validation, name, target } = generator,
    Schema = schemaModule(generator),
    setLine = fields.map((f) => `${f}: not is_nil(s.${f})`).join(", ");
  return `defmodule ${contextModule(generator)} do
  @moduledoc """
  The ${name.pluralSnake} vault: every record belongs to one user and every field is secret.
  Lists say only which fields are set; a value is read or written one field at a time, by the
  vault iframe, with a single-use vault token (${generator.AppData.AppNameCamel}.Vault.Tokens).

  ## Examples

      alias ${contextModule(generator)}, as: Vault

      {:ok, record} = Vault.create_for_user(user_id)
      Vault.list_for_user(user_id)
      Vault.put_field(user_id, record.id, field, value)
      Vault.get_field(user_id, record.id, field)
  """
  import Ecto.Query
  import Ecto.Changeset
  alias ${Schema}, as: Secret

  alias ${target.Db.Repo}, as: Repo

  @kind "${name.singleSnake}"
  @fields ~w(${fields.join(" ")})

  def kind, do: @kind
  def fields, do: @fields

  @doc "The user's records: ids, times and which fields are set. Never a value."
  def list_for_user(user_id) do
    from(s in Secret,
      where: s.user_id == ^to_string(user_id),
      order_by: [desc: s.inserted_at],
      select: %{id: s.id, inserted_at: s.inserted_at, updated_at: s.updated_at, set: %{${setLine}}}
    )
    |> Repo.all()
  end

  @doc "Creates an empty record for the user; its values are written through the vault."
  def create_for_user(user_id), do: %Secret{user_id: to_string(user_id)} |> Repo.insert()

  @doc "Deletes one of the user's records."
  def delete_for_user(user_id, id) do
    with {:ok, secret} <- authorize(user_id, id), do: Repo.delete(secret)
  end

  @doc "The user's record by id: {:ok, record} or {:error, :not_found}."
  def authorize(user_id, id) do
    with {:ok, uuid} <- Ecto.UUID.cast(id),
         %Secret{} = secret <- Repo.get_by(Secret, id: uuid, user_id: to_string(user_id)) do
      {:ok, secret}
    else
      _ -> {:error, :not_found}
    end
  end

  @doc "One decrypted field of the user's record, for the vault only."
  def get_field(user_id, id, field) when field in @fields do
    with {:ok, secret} <- authorize(user_id, id),
         do: {:ok, Map.get(secret, String.to_existing_atom(field)) || ""}
  end

  def get_field(_user_id, _id, _field), do: {:error, :invalid_field}

  @doc "Validates and encrypts one field of the user's record, for the vault only."
  def put_field(user_id, id, field, value) when field in @fields and is_binary(value) do
    with {:ok, secret} <- authorize(user_id, id),
         {:ok, _secret} <- secret |> field_changeset(field, value) |> Repo.update() do
      :ok
    end
  end

  def put_field(_user_id, _id, _field, _value), do: {:error, :invalid_field}

  @doc "The changeset for one field: the genfile's validation rules."
  def field_changeset(secret, field, value) do
    secret
    |> cast(%{field => value}, [String.to_existing_atom(field)])
    |> validate_field(field)
  end

${fields.map((f) => fieldValidation(f, validation[f])).join("\n\n")}
end
`;
};

const context_test = (generator: SecureGenerator) => {
  const { AppData } = generator,
    { field, sample } = sampleValue(generator);
  return `defmodule ${contextModule(generator)}Test do
  use ${AppData.AppNameCamel}.DataCase, async: true
  alias ${contextModule(generator)}, as: Vault
${sample ? `  alias ${generator.target.Db.Repo}, as: Repo\n` : ""}
  test "records belong to their user and lists never hold values" do
    {:ok, record} = Vault.create_for_user("u1")
    assert [%{id: id, set: set}] = Vault.list_for_user("u1")
    assert id == record.id
    refute Map.get(set, :${field})
    assert [] = Vault.list_for_user("u2")
    assert {:error, :not_found} = Vault.authorize("u2", record.id)
  end
${
  sample
    ? `
  test "a value is stored encrypted and read back for its owner only" do
    {:ok, record} = Vault.create_for_user("u1")
    assert :ok = Vault.put_field("u1", record.id, "${field}", "${sample}")
    assert {:ok, "${sample}"} = Vault.get_field("u1", record.id, "${field}")
    assert {:error, :not_found} = Vault.get_field("u2", record.id, "${field}")
    %{rows: [[raw]]} = Repo.query!("SELECT ${field} FROM ${generator.generate.databaseTable}")
    refute raw == "${sample}"
  end
`
    : ""
}
  test "unknown fields are refused" do
    {:ok, record} = Vault.create_for_user("u1")
    assert {:error, :invalid_field} = Vault.put_field("u1", record.id, "nope", "x")
  end
end
`;
};

/** A field the tests can fill without knowing its pattern, and a value its length rules accept. */
const sampleValue = ({ fields, validation }: SecureGenerator) => {
  const field = fields.find((f) => !validation[f]?.pattern) || fields[0],
    rule = validation[field] || {};
  return { field, sample: rule.pattern ? "" : "7".repeat(Math.max(rule.minLength || 1, 1)) };
};

const migrationExists = (dir: string, table: string) =>
  existsSync(dir) && readdirSync(dir).some((f) => f.endsWith(`_create_${table}.exs`));

const gen_vault_entity = async (generator: SecureGenerator) => {
  const { AppData, generate, name, target } = generator,
    caller = "gen_vault_entity",
    { MigrationDir } = target,
    migrationFile = `${timestamp()}_create_${generate.databaseTable}.exs`;
  return Promise.all([
    generateFile(
      {
        dir: join(vaultDir(AppData), "schemas"),
        filename: `${name.singleSnake}.ex`,
        content: schema(generator),
      },
      caller,
    ),
    generateFile(
      { dir: kindsDir(AppData), filename: `${name.singleSnake}.ex`, content: context(generator) },
      caller,
    ),
    migrationExists(MigrationDir, generate.databaseTable)
      ? []
      : generateFile(
          { dir: MigrationDir, filename: migrationFile, content: migration(generator) },
          caller,
        ),
    generate.test
      ? generateFileOnce(
          {
            dir: vaultTestDir(AppData),
            filename: `${name.singleSnake}_vault_test.exs`,
            content: context_test(generator),
          },
          caller,
        )
      : [],
  ]);
};

export { gen_vault_entity, schemaModule, sampleValue };
