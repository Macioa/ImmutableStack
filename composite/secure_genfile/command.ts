/**
 * The secure_genfile command's operations: quick mode, then a new .secure_genfile_<name>.ts.
 * An existing secure genfile is kept as it is, so edits are never lost.
 *
 * @module composite/secure_genfile/command
 * @example
 * ```ts
 * import { run_secure_genfile } from "@/composite/secure_genfile/command";
 * await run_secure_genfile("api_key", { quick: true });
 * ```
 */
import fs from "fs";
import { join } from "@/utils/path";
import { getNamesFromSingularSnakeCase as getNames } from "@/utils/string";
import { log } from "@/utils/logger";
import { getAppData } from "@/readers/get_app_data";
import { start_quick_mode } from "@/utils/quick";
import { secure_genfile_template } from "@/generators/secure_gen/secure_genfile_template";

type RunSecureGenfileOptions = { quick: boolean };

const secure_genfile_name = (genName: string) => `.secure_genfile_${genName}.ts`;

// Creates .secure_genfile_<name>.ts in the current dir unless it is already there
const run_secure_genfile = async (genName: string, { quick }: RunSecureGenfileOptions) => {
  const filename = secure_genfile_name(genName),
    file = join(process.cwd(), filename),
    names = getNames(genName);
  start_quick_mode((await getAppData())?.AppNameSnake || "app", "secure_genfile", { quick });
  if (!names) throw new Error(`Invalid name: ${genName}`);
  if (fs.existsSync(file))
    return log(
      { level: 1, color: "YELLOW" },
      `\n${filename} already exists: edit it, then run -secure_gen\n`,
    );

  fs.writeFileSync(file, secure_genfile_template(names), "utf8");
  log({ level: 1, color: "GREEN" }, `\nCreated ${filename}`);
  log({ level: 1, color: "BLUE" }, `    in ${file}`);
  log(
    { level: 2, color: "YELLOW" },
    `\nSet auth_tags (required), then: immutable -secure_gen ${filename}\n`,
  );
};

export { run_secure_genfile, secure_genfile_name };
