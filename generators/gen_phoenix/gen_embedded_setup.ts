/**
 * Writes what a database needs once before its first imm_embed `embedded` column: the repo's
 * Postgrex types module and the migration that runs ImmEmbed.Migration.setup/0.
 *
 * @module generators/gen_phoenix/gen_embedded_setup
 * @example
 * ```ts
 * import { gen_embedded_setup } from "@/generators/gen_phoenix/gen_embedded_setup";
 * await gen_embedded_setup(generator);
 * ```
 */
import { existsSync, readdirSync } from "fs";
import { generateFileOnce } from "@/generators/index";
import { ImmutableGenerator } from "@/commands/immutable_gen";
import { join } from "@/utils/path";

const SETUP_VERSION = "20000101000003";

const postgrexTypesModule = (repo: string) => `${repo}.PostgrexTypes`;

const repoDir = ({ AppData, target }: ImmutableGenerator) =>
  join(target.Db.DbDir, "lib", AppData.AppNameSnake, target.Db.RepoFile.replace(/\.ex$/, ""));

const postgrex_types = (repo: string) => `require ImmEmbed.PostgrexTypes
ImmEmbed.PostgrexTypes.define(${postgrexTypesModule(repo)})
`;

const setup_migration = (repo: string) => `defmodule ${repo}.Migrations.SetupEmbedded do
  use Ecto.Migration
  import ImmEmbed.Migration

  def up, do: setup()
  def down, do: teardown()
end
`;

const has_setup_migration = (dir: string) =>
  existsSync(dir) && readdirSync(dir).some((f) => f.endsWith("_setup_embedded.exs"));

const gen_embedded_setup = (generator: ImmutableGenerator) => {
  const { target } = generator,
    { Db, MigrationDir } = target,
    { Repo } = Db;
  return Promise.all([
    generateFileOnce(
      { dir: repoDir(generator), filename: "postgrex_types.ex", content: postgrex_types(Repo) },
      "gen_embedded_setup",
    ),
    has_setup_migration(MigrationDir)
      ? []
      : generateFileOnce(
          {
            dir: MigrationDir,
            filename: `${SETUP_VERSION}_setup_embedded.exs`,
            content: setup_migration(Repo),
          },
          "gen_embedded_setup",
        ),
  ]);
};

export { gen_embedded_setup, postgrexTypesModule };
