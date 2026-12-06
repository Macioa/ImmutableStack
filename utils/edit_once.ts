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
import { readFileSync, writeFileSync } from "fs";

// Edits a file once: skipped when the marker is there already. Throws when the anchor is missing,
// so a project that moved its code is reported instead of silently left unchanged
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

export { edit_once };
