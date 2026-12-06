/**
 * path.join and path.resolve that log an error when any segment is empty.
 *
 * @module utils/path
 * @example
 * ```ts
 * import { join } from "@/utils/path";
 * const file = join(appData.UmbrellaDir, "config", "config.exs");
 * ```
 */
import path from "path";

const validatePath = (...args: string[]) => {
  if (!args.reduce((acc, v) => (!!v ? acc : false), true)) {
    console.error("Invalid Path", ...args);
    // throw new Error("Invalid path detected");
  }
};

const join = (...args: string[]) => {
  validatePath(...args);
  return path.join(...args);
};

const resolve = (...args: string[]) => {
  validatePath(...args);
  return path.join(...args);
};

export { join, resolve };
