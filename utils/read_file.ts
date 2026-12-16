/**
 * Reads a project file that may not exist.
 *
 * @module utils/read_file
 * @example
 * ```ts
 * import { readIfExists } from "@/utils/read_file";
 * const lock = readIfExists("mix.lock");
 * ```
 */
import { existsSync, readFileSync } from "fs";

/** The file's text, or "" when there is no such file */
const readIfExists = (file: string) => (existsSync(file) ? readFileSync(file, "utf8") : "");

export { readIfExists };
