/**
 * Commands end with main().catch(exitOnError), so a failure exits non-zero and scripts and CI see it.
 *
 * @module utils/exit
 * @example
 * ```ts
 * import { exitOnError } from "@/utils/exit";
 * main().catch(exitOnError);
 * ```
 */
const exitOnError = (error: unknown) => {
  console.error(error);
  process.exit(1);
};

export { exitOnError };
