/**
 * Writes where a queue's workers run in an env: `config :imm_queue, process_on: [<queue>: :lambda]`
 * in config/<env>/config.exs, merged into the line when there is one. Running it again changes nothing.
 *
 * @module injectors/add_worker/inject_process_on
 * @example
 * ```ts
 * import { inject_process_on } from "@/injectors/add_worker/inject_process_on";
 * await inject_process_on(appData, { queue: "orders", processOn: "lambda", env: "prod" });
 * ```
 */
import { releaseConfigFile } from "@/utils/config_paths";
import { inject_file, Injection, InjectType as T } from "..";
import { AppData } from "@/readers/get_app_data";
import type { FunctionProcessOn } from "@/readers/get_process_on";

type ProcessOnOpts = { queue: string; processOn: FunctionProcessOn; env: string };

const PROCESS_ON_VALUES: FunctionProcessOn[] = ["lambda", "cloud_run"];

/** The process_on line of the env file, uncommented */
const LINE = /^config\s+:imm_queue,\s*process_on:\s*\[([^\]]*)\]/m;

const withPair = (list: string, queue: string, processOn: FunctionProcessOn) => {
  const pair = `${queue}: :${processOn}`,
    isQueue = (p: string) => new RegExp(`^"?${queue}"?:`).test(p),
    pairs = list
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean);
  return (pairs.some(isQueue) ? pairs.map((p) => (isQueue(p) ? pair : p)) : [...pairs, pair]).join(
    ", ",
  );
};

/** Merges the queue into the line, or adds the line at the end of the file */
const withProcessOn =
  ({ queue, processOn }: ProcessOnOpts) =>
  (content: string) =>
    LINE.test(content)
      ? content.replace(
          LINE,
          (_match, list) => `config :imm_queue, process_on: [${withPair(list, queue, processOn)}]`,
        )
      : `${content.trimEnd()}\n\n# Where the queue's workers run in this env; a queue not listed runs on the server\nconfig :imm_queue, process_on: [${queue}: :${processOn}]\n`;

const inject_process_on = ({ UmbrellaDir }: AppData, opts: ProcessOnOpts) => {
  const injections: Injection[] = [[T.REPLACE, /[\s\S]*/, withProcessOn(opts)]];
  return inject_file(
    { file: releaseConfigFile(UmbrellaDir || "", opts.env), injections },
    "inject_process_on",
  );
};

export { inject_process_on, withProcessOn, PROCESS_ON_VALUES };
export type { ProcessOnOpts };
