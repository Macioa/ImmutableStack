/**
 * Creates an Ecto migration file and fills it from the generator's database table types, then formats it.
 *
 * @module generators/gen_phoenix/gen_migration
 * @example
 * ```ts
 * import { createMigration } from "@/generators/gen_phoenix/gen_migration";
 * await createMigration(generator, typeDict);
 * ```
 */
import { exec } from "child_process";
import { readFile, writeFile } from "fs/promises";

const updateMigration = (path: string, generator: any, typeDict: any): Promise<boolean> => {
  const source = (typeDict.DatabaseTable || typeDict.ImmutableGlobal)["ex"],
    nameStr = generator.generate.databaseTable,
    addStr = Object.keys(source)
      .map((k) => `add :${k}, :${source[k]}`)
      .join("\n");

  if (!path) return Promise.reject(false);
  return readFile(path, "utf-8")
    .then((migrationFile) => {
      const updatedFile = migrationFile.replace(/def\s+change\s+do\s*\n{0,10}\s*end/g, (_) => {
        const updatedContent = `
  def up do
    create table(:${nameStr}) do
      ${addStr}

      timestamps()
    end
  end

  def down do
    drop table(:${nameStr})
  end`;
        return updatedContent;
      });

      return writeFile(path, updatedFile, "utf-8");
    })
    .then(() => true)
    .catch((error) => {
      console.log("Could not update migration: ", error);
      throw new Error(`Could not update migration: ${error}`);
    });
};

const createMigrationFile = (generator: any): Promise<string | null> => {
  return new Promise((resolve, reject) => {
    try {
      let command = `mix ecto.gen.migration create_${generator.generate.databaseTable}`;

      exec(command, (err, stdout, stderr) => {
        const match = stdout.match(/\* creating (.+\.exs)/);

        if (match && match[1] && !err && !stderr) {
          resolve(match[1]);
          console.log(`Migration created at ${match[1]}`);
        } else {
          console.error(`Error creating migration: ${err || stderr}`);
          reject(new Error(`Error creating migration: ${err || stderr}`));
        }
      });
    } catch (error) {
      console.error(error);
      reject(new Error(error as string));
    }
  });
};

const createMigration = async (generator: any, typeDict: any) => {
  const path = await createMigrationFile(generator);
  await updateMigration(path || "", generator, typeDict);
  exec(`mix format ${path}`);
};

export { createMigration };
