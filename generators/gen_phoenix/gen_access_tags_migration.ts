/**
 * Writes an auth repo migration registering the access tags a genfile requires (its http_controller
 * and live auth_tags), so the tags exist to be granted. Regenerating reuses the entity's migration.
 *
 * @module generators/gen_phoenix/gen_access_tags_migration
 * @example
 * ```ts
 * import { gen_access_tags_migration } from "@/generators/gen_phoenix/gen_access_tags_migration";
 * await gen_access_tags_migration(generator);
 * ```
 */
import { existsSync, readdirSync } from "fs";
import { generateFile } from "..";
import { ImmutableGenerator } from "@/commands/immutable_gen";
import { has_auth_app } from "@/utils/auth_app";
import { migration_timestamp } from "@/utils/migration_timestamp";

/** Every tag the genfile's routes and live updates require, once each */
const genfile_tags = ({ generate }: ImmutableGenerator) => [
  ...new Set([...(generate.http_controller?.auth_tags || []), ...(generate.live?.auth_tags || [])]),
];

/** The entity's migration file: the one written before, or a new timestamped one */
const migration_file = (dir: string, singleSnake: string) => {
  const suffix = `_register_${singleSnake}_access_tags.exs`;
  return (
    (existsSync(dir) && readdirSync(dir).find((name) => name.endsWith(suffix))) ||
    `${migration_timestamp()}${suffix}`
  );
};

const migration = (
  AppNameCamel: string,
  singleSnake: string,
  singleUpperCamel: string,
  tags: string[],
) =>
  `defmodule ${AppNameCamel}.AuthRepo.Migrations.Register${singleUpperCamel}AccessTags do
  @moduledoc """
  Registers the access tags the ${singleSnake} genfile requires (its auth_tags), so they can be granted.
  Rolling back keeps them: other routes may require them and users may hold them.
  """
  use Ecto.Migration

  @tags ${JSON.stringify(tags).replace(/,/g, ", ")}

  def up do
    Enum.each(@tags, fn tag ->
      execute("""
      INSERT INTO access_tags (name, "desc", inserted_at, updated_at)
      VALUES ('#{tag}', 'Required by the ${singleSnake} routes', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      ON CONFLICT (name) DO NOTHING
      """)
    end)
  end

  def down, do: :ok
end
`;

const gen_access_tags_migration = async (generator: ImmutableGenerator) => {
  const { AppData, name } = generator,
    { AuthMigrationsDir, AppNameCamel } = AppData,
    { singleSnake, singleUpperCamel } = name,
    tags = genfile_tags(generator);
  if (!tags.length || !has_auth_app(AppData)) return [];
  return generateFile(
    {
      dir: AuthMigrationsDir,
      filename: migration_file(AuthMigrationsDir, singleSnake),
      content: migration(AppNameCamel, singleSnake, singleUpperCamel, tags),
    },
    "gen_access_tags_migration",
  );
};

export { gen_access_tags_migration };
