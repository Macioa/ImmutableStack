/**
 * Shared file writers for every generator: generateFile creates the directory, formats and writes a file and logs it to the history cache; generateFileOnce skips files that already exist.
 *
 * @module generators/index
 * @example
 * ```ts
 * import { generateFile } from "@/generators/index";
 * await generateFile({ dir: UmbrellaDir, filename: ".gitignore", content }, "gen_gitignore");
 * ```
 */
import { mkdirSync, writeFileSync, existsSync, unlinkSync } from "fs";
import { resolve, join } from "@/utils/path";
import { log } from "@/utils/logger";
import { format } from "@/utils/format";

import { cacheLog } from "@/utils/history_cache";

type FileGeneration = {
  dir: string;
  filename: string;
  content: string;
};

const generateFile = async (
  { filename, dir, content }: FileGeneration,
  caller: string | null = null,
) => {
  try {
    cacheLog({ filename, dir }, caller);
    const path = resolve(dir),
      file = join(dir, filename);
    if (!!caller) log({ level: 5, color: "TAN" }, caller);
    log({ level: 5 }, `Generating ${filename} ...`);
    log({ level: 9 }, content);

    mkdirSync(path, { recursive: true });
    if (existsSync(file)) unlinkSync(file);
    writeFileSync(file, content, "utf8");
    await format(file);

    return [file];
  } catch (e) {
    throw new Error(`Error in ${caller}`, { cause: e });
  }
};

/** Writes the file only when it is not there yet, so a rerun keeps what the user changed */
const generateFileOnce = async (file: FileGeneration, caller: string | null = null) =>
  existsSync(join(file.dir, file.filename)) ? [] : generateFile(file, caller);

export { generateFile, generateFileOnce };
export type { FileGeneration };
