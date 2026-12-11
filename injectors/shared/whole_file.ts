/**
 * Whole-file injections: rewrite a file's full text with a function, optionally only when the file
 * exists or only once per marker.
 *
 * @module injectors/shared/whole_file
 * @example
 * ```ts
 * import { rewrite_file, edit_once_if_exists } from "@/injectors/shared/whole_file";
 * await rewrite_file("mix.exs", (content) => content.trimEnd() + "\n", "caller");
 * await edit_once_if_exists("mix.exs", ":my_dep", (content) => content.replace("[", "[:my_dep, "), "caller");
 * ```
 */
import { existsSync } from "fs";
import { inject_file, Injection, InjectType } from "../index";

/** An injection that hands the whole file text to edit */
const whole_file = (edit: (content: string) => string): Injection => [
  InjectType.REPLACE,
  /[\s\S]*/,
  edit,
];

/** Rewrites the whole file through edit */
const rewrite_file = (file: string, edit: (content: string) => string, caller: string) =>
  inject_file({ file, injections: [whole_file(edit)] }, caller);

/** Rewrites the file through edit when it exists; a missing file is left alone */
const rewrite_if_exists = (file: string, edit: (content: string) => string, caller: string) =>
  existsSync(file) ? rewrite_file(file, edit, caller) : Promise.resolve([]);

/** Rewrites an existing file through edit unless it already holds marker */
const edit_once_if_exists = (
  file: string,
  marker: string,
  edit: (content: string) => string,
  caller: string,
) =>
  rewrite_if_exists(
    file,
    (content) => (content.includes(marker) ? content : edit(content)),
    caller,
  );

export { whole_file, rewrite_file, rewrite_if_exists, edit_once_if_exists };
