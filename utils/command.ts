/**
 * Shared steps for the commands in commands/: argument guards, usage exits, name cleanup and finding the umbrella project.
 *
 * @module utils/command
 * @example
 * ```ts
 * import { requireArg, requireUmbrella } from "@/utils/command";
 * const name = requireArg(args[0], USAGE),
 *   appData = await requireUmbrella();
 * ```
 */
import { getAppData, AppData } from "@/readers/get_app_data";
import { toCleanSnake } from "./string";

const UMBRELLA_MISSING =
  "Could not find umbrella project. Please run this command from the umbrella root directory.";

/** Prints the message and exits */
const fail = (message: string): never => {
  console.error(message);
  return process.exit(1);
};

/** Whether env can name a release environment and its folder */
const isEnvName = (env: string = "") => /^[a-z0-9_]+$/.test(env);

/** Prints the usage lines and exits */
const exitWithUsage = (usage: string[]): never => {
  usage.forEach((line) => console.error(line));
  return process.exit(1);
};

/** The arg when given, otherwise the usage and exit */
const requireArg = (value: string | undefined, usage: string[]): string =>
  value || exitWithUsage(usage);

/** The umbrella project's AppData, or an error and exit when run outside one */
const requireUmbrella = async (): Promise<AppData> => {
  const appData = (await getAppData()) as AppData | undefined;
  return appData || (console.error(UMBRELLA_MISSING), process.exit(1));
};

/** The port arg as a number, or an error and exit when it is outside 1024-65535 */
const requirePortInRange = (portArg?: string): number | undefined => {
  const port = portArg ? parseInt(portArg, 10) : undefined,
    outOfRange = port !== undefined && (isNaN(port) || port < 1024 || port > 65535);
  return outOfRange
    ? (console.error(`Invalid port: ${portArg}. Port must be between 1024 and 65535.`),
      process.exit(1))
    : port;
};

/** A project name arg: spaces and dashes become underscores, then only a-z, 0-9 and _ remain */
const toProjectName = (arg: string) => toCleanSnake(arg);

/** A name arg as a snake_case identifier: lowercase letters, digits and underscores */
const toSnakeName = (arg = "") => arg.toLowerCase().replace(/[^a-z0-9_]/g, "");

export {
  fail,
  isEnvName,
  exitWithUsage,
  requireArg,
  requirePortInRange,
  requireUmbrella,
  toProjectName,
  toSnakeName,
  UMBRELLA_MISSING,
};
