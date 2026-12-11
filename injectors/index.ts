/**
 * Core file injection: applies regex based insert or replace injections to a file, with optional formatting and once-only markers.
 *
 * @module injectors/index
 * @example
 * ```ts
 * import { inject_file, InjectType } from "@/injectors";
 * inject_file({ file: "mix.exs", injections: [[InjectType.AFTER, /apps: \[/, ":my_app, "]] }, "caller");
 * ```
 */
import fs from "fs";
import { format, isPendingFormat } from "../utils/format";
import { cacheLogByPath as cacheLog } from "../utils/history_cache";
import { log } from "@/utils/logger";

type Injection = [InjectType, RegExp, string | ((s: string) => string)];

enum InjectType {
  BEFORE = "BEFORE",
  AFTER = "AFTER",
  REPLACE = "REPLACE",
}

type FileInjection = {
  file: string;
  injections: Injection[];
  /** Formats a file still queued by deferred formatting before matching, for injections whose regex expects formatted code */
  formatFirst?: boolean;
};

/**
 * Debug (FORMAT_PROBE=1): reports injections whose regex misses a still-unformatted file,
 * which need formatFirst, then formats the file so the run continues
 */
const probeFormatNeed = async (file: string, injections: Injection[], caller: string | null) => {
  if (!isPendingFormat(file)) return;
  const raw = fs.readFileSync(file, "utf8"),
    misses = injections.filter(
      ([, regex, content]) =>
        typeof content != "function" && !new RegExp(regex.source, regex.flags).test(raw),
    );
  if (!misses.length) return;
  console.log(`NEEDS_FORMAT_FIRST ${caller} ${file}`);
  await format(file, { force: true });
};

const inject_file = async (
  { file, injections, formatFirst = false }: FileInjection,
  caller: string | null = null,
) => {
  try {
    if (process.env.FORMAT_PROBE) await probeFormatNeed(file, injections, caller);
    if (formatFirst && isPendingFormat(file)) await format(file, { force: true });
    if (!!caller) log({ level: 5, color: "TAN" }, caller);
    log({ level: 5 }, `Injecting into ${file} ...`);

    return new Promise((resolve, reject) => {
      cacheLog(file, caller);
      let content = fs.readFileSync(file, "utf8");
      let new_file = content;

      injections.forEach(([type, regex, new_content]: Injection) => {
        log({ level: 7 }, `Injecting ${new_content} into ${file}`);
        log({ level: 9 }, "File: ", new_file);
        switch (type) {
          case InjectType.REPLACE:
            const isFunctionReplacement = typeof new_content == "function",
              patternMissing = (replaced: string) => replaced == new_file || replaced == "",
              replaced = isFunctionReplacement
                ? new_content(new_file)
                : new_file.replace(regex, new_content);
            if (isFunctionReplacement) {
              log({ level: 8 }, `Applied function replacement in ${file}`);
              new_file = replaced;
            } else if (!!new_content && patternMissing(replaced)) {
              error(regex, file, reject);
              return;
            } else {
              log({ level: 8 }, `Found ${regex} in ${file}`);
              new_file = replaced;
            }
            break;
          default:
            new_file =
              insert(new_file, file, [type, regex, new_content]) || error(regex, file, reject);
        }
      });

      if (new_file.length) {
        fs.writeFileSync(file, new_file, "utf8");
        format(file).then(() => resolve([file]), reject);
      } else reject(new Error(`Insertion failed for ${file}`));
    });
  } catch (e) {
    throw new Error(`Error in ${caller}`, { cause: e });
  }
};

const error = (regex: RegExp, file: string, reject: Function) => {
  console.error(`${regex} not found in the ${file} file.`);
  reject(new Error(`Insertion failed for ${file}`));
  return "";
};

const insert = (content: string, file: string, [type, regex, new_content]: Injection) => {
  const match = new RegExp(regex.source, regex.flags).exec(content);
  if (!match) return null;
  let index = match.index as number;
  log({ level: 8 }, `Found ${regex} at ${index} in ${file}`);
  if (type === InjectType.AFTER) index += match[0].length;
  else if (type != InjectType.BEFORE) return null;
  return content.slice(0, index) + new_content + content.slice(index);
};

/** Applies the injections only once: a file that already holds the marker is left as it is
 */
const inject_once = (file: string, marker: string, injections: Injection[], caller: string) =>
  fs.readFileSync(file, "utf8").includes(marker)
    ? Promise.resolve([file])
    : inject_file({ file, injections }, caller);

const append_once = (file: string, marker: string, block: string, caller: string) =>
  inject_once(
    file,
    marker,
    [
      [
        InjectType.REPLACE,
        /[\s\S]*/,
        (content: string) => `${content.trimEnd()}
${block}`,
      ],
    ],
    caller,
  );

export { append_once, inject_file, inject_once, InjectType };
export type { FileInjection, Injection };
