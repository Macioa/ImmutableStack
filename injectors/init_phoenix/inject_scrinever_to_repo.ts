/**
 * Adds `use Scrivener` to the core app's Repo and sets its adapter for the project's database.
 *
 * @module injectors/init_phoenix/inject_scrinever_to_repo
 * @example
 * ```ts
 * import { inject_scrinever } from "@/injectors/init_phoenix/inject_scrinever_to_repo";
 * await inject_scrinever(appData);
 * ```
 */
import path from "path";
import { inject_file, InjectType, Injection } from "../index";
import { AppData } from "../../readers/get_app_data";
import { db } from "../../utils/database";

const inject_scrinever = async ({ LibDir, AppNameSnake, Database }: AppData) => {
  const file = path.join(LibDir || ".", `lib/${AppNameSnake}/repo.ex`),
    injections: Injection[] = [
      [InjectType.BEFORE, /end[\s\n]*$/, `  use Scrivener\n`],
      [InjectType.REPLACE, /adapter:/, db(Database).adaptRepo],
    ];

  return inject_file({ file, injections }, "inject_scrinever");
};

export { inject_scrinever };
