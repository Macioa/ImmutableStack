/**
 * Turns an MCP tool call into the `immutable` command line: the command flag, then its
 * positional args and flags, as the CLI parses them (`utils/flags.ts`).
 *
 * @module mcp/args
 * @example
 * ```ts
 * import { toArgv } from "./args";
 * toArgv("addDb", { name: "events", time_series: true }); // ["-add_db", "events", "-time_series"]
 * ```
 */

type Input = Record<string, unknown>;

const str = (value: unknown) => (value === undefined || value === null ? "" : String(value));

const list = (value: unknown) => (Array.isArray(value) ? value.map(str).filter(Boolean) : []);

/** [arg] when the value is set, [] otherwise */
const opt = (value: unknown) => (str(value) ? [str(value)] : []);

/** [flag] when the value is true */
const flag = (value: unknown, name: string) => (value === true ? [name] : []);

/** [flag, value] when the value is set */
const valueFlag = (value: unknown, name: string) => (str(value) ? [name, str(value)] : []);

const QUEUE_TYPES: Record<string, string> = {
  queue: "-queue",
  pubsub: "-pubsub",
  logstream: "-logstream",
};

/** key: value pairs as -settings takes them: "key:" "value" */
const settingsSet = (values: unknown) =>
  Object.entries((values || {}) as Record<string, unknown>).flatMap(([key, value]) => [
    `${key}:`,
    str(value),
  ]);

const settingsArgs = ({ action, key, values }: Input) => {
  switch (action) {
    case "get":
      return ["-get", str(key)];
    case "print":
      return ["-print"];
    case "clear":
      return ["-clear"];
    default:
      return settingsSet(values);
  }
};

/**
 * The release positionals: env, then components (empty when only a platform is given), then platform
 */
const releaseArgs = ({ env, components, platform, cloud }: Input) => {
  const names = list(components).join(","),
    positionals = str(platform) ? [names, str(platform)] : opt(names);
  return [str(env), ...positionals, ...valueFlag(cloud, "-cloud")];
};

const ARGV: Record<string, (input: Input) => string[]> = {
  init: ({ project_name, agents }) => [
    "-init",
    str(project_name),
    ...valueFlag(list(agents).join(","), "-agents"),
  ],
  genfile: ({ name }) => ["-genfile", str(name)],
  gen: ({ genfile_path }) => ["-gen", str(genfile_path)],
  genChannel: ({ channel_name }) => ["-gen_channel", str(channel_name)],
  addApi: ({ api_name, port }) => ["-add_api", str(api_name), ...opt(port)],
  addUi: ({ ui_name }) => ["-add_ui", str(ui_name)],
  addAuth: ({ uis, port }) => ["-add_auth", ...list(uis), ...opt(port)],
  addDb: ({ name, time_series, vector }) => [
    "-add_db",
    str(name),
    ...flag(time_series, "-time_series"),
    ...flag(vector, "-vector"),
  ],
  addMobile: ({ name }) => ["-add_mobile", ...opt(name)],
  addQueue: ({ queue_name, type }) => [
    "-add_queue",
    str(queue_name),
    QUEUE_TYPES[str(type)] || "-queue",
  ],
  addWorker: ({ worker_name, queue, process_on, env }) => [
    "-add_worker",
    str(worker_name),
    ...valueFlag(queue, "-queue"),
    ...valueFlag(process_on, "-process_on"),
    ...valueFlag(env, "-env"),
  ],
  addPayments: () => ["-add_payments"],
  release: (input) => ["-release", ...releaseArgs(input)],
  settings: (input) => ["-settings", ...settingsArgs(input)],
};

/** The argv for a tool, or undefined for a tool the MCP does not run */
const toArgv = (tool: string, input: Input = {}) => ARGV[tool] && ARGV[tool](input);

export { toArgv };
export type { Input };
