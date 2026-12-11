/**
 * Edits a file once: skipped when the marker is already there. Throws when the anchor is missing, so a project that moved its code is reported instead of silently left unchanged.
 *
 * @module utils/edit_once
 * @example
 * ```ts
 * import { edit_once } from "@/utils/edit_once";
 * edit_once(file, "require_2fa:", /config :my_app,/, (match) => `${match}\n  require_2fa: false,`, "add_auth");
 * ```
 */
import { existsSync, readFileSync, writeFileSync } from "fs";

/**
 * Edits a file once: skipped when the marker is there already. Throws when the anchor is missing,
 * so a project that moved its code is reported instead of silently left unchanged
 */
const edit_once = (
  file: string,
  marker: string,
  anchor: RegExp,
  replace: (match: string) => string,
  caller: string,
) => {
  const content = readFileSync(file, "utf8");
  if (content.includes(marker)) return [];
  if (!anchor.test(content)) throw new Error(`${caller}: could not find ${anchor} in ${file}`);
  writeFileSync(file, content.replace(anchor, replace), "utf8");
  return [file];
};

const edit_once_if_present = (
  file: string,
  marker: string,
  anchor: RegExp,
  replace: (match: string) => string,
  caller: string,
) => (existsSync(file) ? edit_once(file, marker, anchor, replace, caller) : []);

const edit_once_if_matches = (
  file: string,
  marker: string,
  anchor: RegExp,
  replace: (match: string) => string,
  caller: string,
) =>
  existsSync(file) && anchor.test(readFileSync(file, "utf8"))
    ? edit_once(file, marker, anchor, replace, caller)
    : [];

export { edit_once, edit_once_if_matches, edit_once_if_present };
