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
