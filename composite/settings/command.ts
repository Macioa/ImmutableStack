/**
 * The settings command's operations: clear, print, get or update the saved settings.
 *
 * @module composite/settings/command
 * @example
 * ```ts
 * import { run_settings } from "@/composite/settings/command";
 * await run_settings(["my_key:", "my_value"]);
 * ```
 */
import { log } from "@/utils/logger";
import { clearSettings, getSetting, readSettings, updateSetting } from "@/utils/settings";

const chunk2 = (a: (string | number)[]) =>
  //@ts-ignore
  a.reduce((r, v, i) => (i % 2 ? r[r.length - 1].push(v) : r.push([v]), r), []);

/** Clears the settings */
const clear_settings = () => {
  clearSettings();
  log({ level: 1, color: "GREEN" }, "Settings cleared", {});
};

/** Prints all settings */
const print_settings = async () => {
  const settings = await readSettings();
  log({ level: 1, color: "GREEN" }, "Found settings.", { settings });
};

/** Prints the values of the given keys */
const get_settings = async (keys: string[]) => {
  const r = keys.map(async (a) => await getSetting(a)),
    result = await Promise.all(r);
  log({ level: 1, color: "GREEN" }, "Found settings.", { result });
};

/** Saves key: value pairs, trailing ":" or "," stripped */
const update_settings = async (args: string[]) => {
  const newSettings: [string, string][] = chunk2(args.map((a) => a.replace(/[:,]$/, ""))),
    stngs = newSettings.reduce((acc: Record<string, string>, [key, value]) => {
      acc[key] = value;
      return acc;
    }, {});
  await updateSetting(stngs);
  log({ level: 1, color: "GREEN" }, "Settings updated", await readSettings());
};

/** Runs -clear, -print or -get, otherwise saves the args as key: value pairs */
const run_settings = async (args: string[]) => {
  switch (args[0]) {
    case "-clear":
      return clear_settings();
    case "-print":
      return print_settings();
    case "-get":
      return get_settings(args.slice(1));
    default:
      return update_settings(args);
  }
};

export { run_settings };
