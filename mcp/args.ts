/**
 * Turns an MCP tool call into the `immutable` command line: the command flag, then its
 * positional args and flags, as the CLI parses them (`utils/flags.ts`).
 *
 * A release takes env, then components (empty when only a platform is given), then platform. A tool
 * the MCP does not run has no args.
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

const argIfSet = (value: unknown) => (str(value) ? [str(value)] : []);

const flagIfTrue = (value: unknown, name: string) => (value === true ? [name] : []);

const flagWithValueIfSet = (value: unknown, name: string) => (str(value) ? [name, str(value)] : []);

const QUEUE_TYPES: Record<string, string> = {
  queue: "-queue",
  pubsub: "-pubsub",
  logstream: "-logstream",
};

const settingsKeyValueArgs = (values: unknown) =>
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
      return settingsKeyValueArgs(values);
  }
};

const releaseArgs = ({ env, components, platform, cloud, public: isPublic, force }: Input) => {
  const names = list(components).join(","),
    positionals = str(platform) ? [names, str(platform)] : argIfSet(names);
  return [
    str(env),
    ...positionals,
    ...flagWithValueIfSet(cloud, "-cloud"),
    ...flagIfTrue(isPublic, "-public"),
    ...flagIfTrue(force, "-force"),
  ];
};

const ARGV: Record<string, (input: Input) => string[]> = {
  init: ({ project_name, agents }) => [
    "-init",
    str(project_name),
    ...flagWithValueIfSet(list(agents).join(","), "-agents"),
  ],
  genfile: ({ name }) => ["-genfile", str(name)],
  gen: ({ genfile_path }) => ["-gen", str(genfile_path)],
  genChannel: ({ channel_name }) => ["-gen_channel", str(channel_name)],
  addApi: ({ api_name, port }) => ["-add_api", str(api_name), ...argIfSet(port)],
  addGraphql: ({ apis, port }) => ["-add_graphql", ...list(apis), ...argIfSet(port)],
  addUi: ({ ui_name }) => ["-add_ui", str(ui_name)],
  addAuth: ({ uis, port }) => ["-add_auth", ...list(uis), ...argIfSet(port)],
  addDb: ({ name, time_series, vector }) => [
    "-add_db",
    str(name),
    ...flagIfTrue(time_series, "-time_series"),
    ...flagIfTrue(vector, "-vector"),
  ],
  addMobile: ({ name }) => ["-add_mobile", ...argIfSet(name)],
  addQueue: ({ queue_name, type }) => [
    "-add_queue",
    str(queue_name),
    QUEUE_TYPES[str(type)] || "-queue",
  ],
  addWorker: ({ worker_name, queue, process_on, env }) => [
    "-add_worker",
    str(worker_name),
    ...flagWithValueIfSet(queue, "-queue"),
    ...flagWithValueIfSet(process_on, "-process_on"),
    ...flagWithValueIfSet(env, "-env"),
  ],
  addPayments: () => ["-add_payments"],
  release: (input) => ["-release", ...releaseArgs(input)],
  settings: (input) => ["-settings", ...settingsArgs(input)],
};

const toArgv = (tool: string, input: Input = {}) => ARGV[tool] && ARGV[tool](input);

export { toArgv };
export type { Input };
