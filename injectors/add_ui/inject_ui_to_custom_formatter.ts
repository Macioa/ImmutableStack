/**
 * Adds a UI to the custom formatter's app patterns and format dirs, unless it is already there.
 *
 * @module injectors/add_ui/inject_ui_to_custom_formatter
 * @example
 * ```ts
 * import { inject_ui_to_custom_formatter } from "@/injectors/add_ui/inject_ui_to_custom_formatter";
 * inject_ui_to_custom_formatter(appData, "admin");
 * ```
 */
import path from "path";
import { existsSync } from "fs";
import { inject_file, Injection, InjectType } from "../index";
import { AppData } from "@/readers/get_app_data";
import { log } from "@/utils/logger";

/** Projects made before mix format moved into mix.exs list their UIs here; newer ones find them on disk */
const lists_uis_in_custom_formatter = (file: string) => existsSync(file);

/** Add the UI to the app pattern of a matched regex, unless it is already there */
const addUiToPattern = (content: string, match: RegExpMatchArray, uiName: string) => {
  const [fullMatch, _appName, existingPattern] = match,
    newPattern = `(${existingPattern}|${uiName})`;

  if (existingPattern.includes(uiName)) return content;
  return content.replace(fullMatch, fullMatch.replace(existingPattern, newPattern));
};

/** Add the UI to a matched format_dirs array, unless it is already there */
const addUiToFormatDirs = (
  content: string,
  match: RegExpMatchArray,
  { AppNameSnake, uiName }: { AppNameSnake: string; uiName: string },
) => {
  const existingDirs = match[1],
    newDirs = `${existingDirs}, "${AppNameSnake}_${uiName}"`;

  if (existingDirs.includes(`"${AppNameSnake}_${uiName}"`)) return content;
  return content.replace(
    match[0],
    `format_dirs = [${newDirs}, "${AppNameSnake}/lib/typescript"] |> Enum.uniq()`,
  );
};

const inject_ui_to_custom_formatter = async (appdata: AppData, uiName: string) => {
  const { AppNameSnake, LibDir } = appdata,
    file = path.join(LibDir, "lib/mix/tasks/custom_formatter.ex"),
    _logged = log(
      { level: 2, color: "BLUE" },
      `\nAdding ${AppNameSnake}_${uiName} to custom formatter...`,
    ),
    addToSplitWithContains: Injection = [
      InjectType.REPLACE,
      /(String\.contains\?\(path, "apps\/[^"]+"\) \|\|)/,
      `$1 String.contains?(path, "apps/${AppNameSnake}_${uiName}") ||`,
    ],
    addToAppPattern: Injection = [
      InjectType.REPLACE,
      /String\.replace\(&1, ~r\/\(\.\*\)\{0,1\}apps\\\\\/[^\/]+_(.+?)\\\\\//,
      (content: string) => {
        const match = content.match(
          /String\.replace\(&1, ~r\/\(\.\*\)\{0,1\}apps\\\\\/([^\/]+)_(.+?)\\\\\//,
        );
        if (!match) return content;
        return addUiToPattern(content, match, uiName);
      },
    ],
    addToFormatDirs: Injection = [
      InjectType.REPLACE,
      /format_dirs\s*=\s*\[([^\]]+), "[^"]+\/lib\/typescript"\]\s*\|>\s*Enum\.uniq\(\)/,
      (content: string) => {
        const match = content.match(
          /format_dirs\s*=\s*\[([^\]]+), "[^"]+\/lib\/typescript"\]\s*\|>\s*Enum\.uniq\(\)/,
        );
        if (!match) return content;
        return addUiToFormatDirs(content, match, { AppNameSnake, uiName });
      },
    ],
    injections = [addToSplitWithContains, addToAppPattern, addToFormatDirs];

  if (!lists_uis_in_custom_formatter(file)) return [];
  return inject_file({ file, injections }, "inject_ui_to_custom_formatter");
};

export { inject_ui_to_custom_formatter };
