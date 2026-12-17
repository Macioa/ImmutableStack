/**
 * Writes a generator's Ecto schema and its create-table migration unless the schema file already exists.
 * The output mirrors Phoenix's phx.gen.schema templates, but is written directly so every Ecto type
 * (binary_id, id) works, not only the types phx.gen.schema accepts.
 *
 * @module generators/gen_phoenix/phx_gen_schema
 * @example
 * ```ts
 * import { gen_schema } from "@/generators/gen_phoenix/phx_gen_schema";
 * await gen_schema(generator, genTypes);
 * ```
 */
import { existsSync, readFileSync } from "fs";
import { GenTypes, ImmutableGenerator } from "@/commands/immutable_gen";
import { generateFile } from "@/generators/index";
import { arrayInner } from "@/readers/genfile/typedict";
import { log } from "@/utils/logger";
import { join } from "@/utils/path";

type Field = [name: string, type: string];
type SchemaOptions = {
  binaryId: boolean;
  timestampType: string;
  tenantRepo?: string;
};

/** Phoenix's file name for a schema module: OrderItem -> order_item */
const underscore = (schema: string) =>
  schema.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();

/** Macro.camelize: order_items -> OrderItems */
const camelize = (snake: string) =>
  snake.replace(/(^|_)([a-z0-9])/g, (_, __, c) => c.toUpperCase());

const schema_file = (
  schema: string,
  { LibDir, AppNameSnake }: ImmutableGenerator["AppData"],
) => join(LibDir, `lib/${AppNameSnake}/${underscore(schema)}.ex`);

const schema_exists = ({ generate, AppData }: ImmutableGenerator) => {
  const { schema } = generate;
  return existsSync(schema_file(schema || "", AppData));
};

/** Genfile type -> Ecto type: json is not an Ecto type, map is; an array names its inner type */
const ecto_type = (type: string): string => {
  const inner = arrayInner(type);
  if (inner) return `array<${ecto_type(inner)}>`;
  switch (type) {
    case "json":
      return "map";
    default:
      return type;
  }
};

/** Schema.schema_type: the schema's field type, where it differs from the migration's */
const schema_type = (type: string): string => {
  const inner = arrayInner(type);
  if (inner) return `{:array, ${schema_type(inner)}}`;
  switch (type) {
    case "text":
      return ":string";
    case "uuid":
      return "Ecto.UUID";
    default:
      return `:${type}`;
  }
};

/** Schema.type_for_migration: {:array, :inner} or :type */
const migration_type = (type: string) => {
  const inner = arrayInner(type);
  return inner ? `{:array, :${inner}}` : `:${type}`;
};

/** The web app's `config :<web>, generators: [...]`, the options phx.gen.schema reads */
const schema_options = (umbrellaDir: string, webLib: string): SchemaOptions => {
  const file = join(umbrellaDir, "config/config.exs"),
    config = existsSync(file) ? readFileSync(file, "utf8") : "",
    generators =
      config.match(
        new RegExp(`config :${webLib},\\s*generators: \\[([^\\]]*)\\]`),
      )?.[1] || "";
  return {
    binaryId: /binary_id:\s*true/.test(generators),
    timestampType:
      generators.match(/timestamp_type:\s*:(\w+)/)?.[1] || "naive_datetime",
  };
};

/** Schema.schema_defaults and Schema.migration_defaults */
const field_default = (type: string, { migration = false } = {}) =>
  type === "boolean"
    ? `, default: false${migration ? ", null: false" : ""}`
    : "";

/** Schema.required_fields: map fields are optional */
const required = (fields: Field[]) =>
  fields.filter(([, type]) => type !== "map");

const timestamps = ({ timestampType }: SchemaOptions) =>
  `timestamps(${timestampType === "naive_datetime" ? "" : `type: :${timestampType}`})`;

const atoms = (fields: Field[]) =>
  fields.map(([name]) => `:${name}`).join(", ");

/** A tenant entity's account: set from the request by the repo, never cast from its params */
const tenant_schema = (singular: string, { tenantRepo }: SchemaOptions) =>
  tenantRepo
    ? {
        field: "\n    field :account_id, :binary_id",
        change: `
    |> put_change(:account_id, ${singular}.account_id || ${tenantRepo}.get_account_id())
    |> validate_required([:account_id], message: "is required; sign in to an account (account_id in the access token)")`,
        marker: "\n  @doc false\n  def __tenant__, do: true\n",
      }
    : { field: "", change: "", marker: "" };

/** Genfile type -> the Elixir typespec of the value a schema field holds */
const spec_type = (type: string): string => {
  const inner = arrayInner(type);
  if (inner) return `[${spec_type(inner)}]`;
  switch (type) {
    case "integer":
    case "id":
      return "integer()";
    case "float":
      return "float()";
    case "decimal":
      return "Decimal.t()";
    case "string":
    case "text":
      return "String.t()";
    case "binary":
      return "binary()";
    case "boolean":
      return "boolean()";
    case "date":
      return "Date.t()";
    case "time":
      return "Time.t()";
    case "naive_datetime":
      return "NaiveDateTime.t()";
    case "utc_datetime":
      return "DateTime.t()";
    case "uuid":
    case "binary_id":
      return "Ecto.UUID.t()";
    case "map":
    case "json":
      return "map()";
    default:
      return "term()";
  }
};

/** The schema's @type t: its id, fields, tenant account and timestamps, each nil until loaded */
const schema_typespec = (
  fields: Field[],
  { binaryId, timestampType, tenantRepo }: SchemaOptions,
) => {
  const stamp = spec_type(timestampType.replace(/_usec$/, "")),
    typed: Field[] = [
      ["id", binaryId ? "binary_id" : "id"],
      ...fields,
      ...(tenantRepo ? ([["account_id", "binary_id"]] as Field[]) : []),
    ];
  return `
  @type t :: %__MODULE__{
${[...typed.map(([name, type]) => `${name}: ${spec_type(type)} | nil`), `inserted_at: ${stamp} | nil`, `updated_at: ${stamp} | nil`].map((line) => `          ${line}`).join(",\n")}
        }
`;
};

/** priv/templates/phx.gen.schema/schema.ex.eex */
const schema_content = (
  module: string,
  table: string,
  fields: Field[],
  options: SchemaOptions,
) => {
  const singular = underscore(module.split(".").pop() || ""),
    tenant = tenant_schema(singular, options),
    primaryKey = options.binaryId
      ? `\n  @primary_key {:id, :binary_id, autogenerate: true}\n  @foreign_key_type :binary_id`
      : "";
  return `defmodule ${module} do
  use Ecto.Schema
  import Ecto.Changeset
${primaryKey}
${schema_typespec(fields, options)}
  schema "${table}" do
${fields.map(([name, type]) => `    field :${name}, ${schema_type(type)}${field_default(type)}`).join("\n")}${tenant.field}

    ${timestamps(options)}
  end

  @doc false
  def changeset(${singular}, attrs) do
    ${singular}
    |> cast(attrs, [${atoms(fields)}])
    |> validate_required([${atoms(required(fields))}])${tenant.change}
  end
${tenant.marker}end
`;
};

const migration_fields = (fields: Field[]) =>
  fields
    .map(
      ([name, type]) =>
        `      add :${name}, ${migration_type(type)}${field_default(type, { migration: true })}`,
    )
    .join("\n");

/** priv/templates/phx.gen.schema/migration.exs.eex */
const migration_content = (
  repo: string,
  table: string,
  fields: Field[],
  options: SchemaOptions,
) => {
  const primaryKey = options.binaryId
      ? "      add :id, :binary_id, primary_key: true\n"
      : "",
    account = options.tenantRepo
      ? "\n      add :account_id, :binary_id, null: false"
      : "",
    accountIndex = options.tenantRepo
      ? `\n\n    create index(:${table}, [:account_id])`
      : "";
  return `defmodule ${repo}.Migrations.Create${camelize(table)} do
  use Ecto.Migration

  def change do
    create table(:${table}${options.binaryId ? ", primary_key: false" : ""}) do
${primaryKey}${migration_fields(fields)}${account}

      ${timestamps(options)}
    end${accountIndex}
  end
end
`;
};

/** phx.gen.schema's migration timestamp: UTC yyyyMMddHHmmss */
const migration_timestamp = () =>
  new Date().toISOString().replace(/\D/g, "").slice(0, 14);

const write_schema = async (
  generator: ImmutableGenerator,
  genTypes: GenTypes,
) => {
  const { generate, AppData, target, tenant } = generator,
    { schema, databaseTable } = generate,
    { AppNameCamel, UmbrellaDir } = AppData,
    { WebLib, Db, MigrationDir } = target,
    name = schema || "",
    table = databaseTable || "",
    source = (genTypes.Schema || genTypes.ImmutableGlobal)?.["ex"] || {},
    fields: Field[] = Object.keys(source).map((k) => [
      k,
      ecto_type(String(source[k])),
    ]),
    options: SchemaOptions = {
      ...schema_options(UmbrellaDir, WebLib),
      ...(tenant ? { tenantRepo: Db.Repo } : {}),
    },
    _logged = log({ level: 9 }, "Gen schema source: ", source),
    _announced = log(
      { level: 2, color: "BLUE" },
      `Generating Phoenix Schema and Migrations for ${name}`,
    ),
    schemaFile = await generateFile(
      {
        dir: join(schema_file(name, AppData), ".."),
        filename: `${underscore(name)}.ex`,
        content: schema_content(
          `${AppNameCamel}.${name}`,
          table,
          fields,
          options,
        ),
      },
      "gen_schema",
    ),
    migrationFile = await generateFile(
      {
        dir: MigrationDir,
        filename: `${migration_timestamp()}_create_${table}.exs`,
        content: migration_content(Db.Repo, table, fields, options),
      },
      "gen_schema_migration",
    );

  return [...schemaFile, ...migrationFile];
};

const gen_schema = async (
  generator: ImmutableGenerator,
  genTypes: GenTypes,
) => {
  const { generate } = generator,
    { schema } = generate,
    keepSchemaToAvoidOverwritePromptAndDuplicateMigration =
      schema_exists(generator);

  if (keepSchemaToAvoidOverwritePromptAndDuplicateMigration) {
    log(
      { level: 2, color: "YELLOW" },
      `Schema ${schema} already exists, keeping it and its migration. Add a migration for any field changes.`,
    );
    return [];
  }

  return write_schema(generator, genTypes);
};

export { gen_schema, schema_exists, schema_options, spec_type };
