import path from "path";
import { inject_file, Injection, InjectType } from "../index";
import { AppData } from "@/readers/get_app_data";
import { log } from "@/utils/logger";

// Add the UI to the app pattern of a matched regex, unless it is already there
const addUiToPattern = (content: string, match: RegExpMatchArray, uiName: string) => {
  const [fullMatch, _appName, existingPattern] = match,
    newPattern = `(${existingPattern}|${uiName})`;

  // Add new UI to the regex pattern if not already there
  if (existingPattern.includes(uiName)) return content;
  return content.replace(fullMatch, fullMatch.replace(existingPattern, newPattern));
};

// Add the UI to a matched format_dirs array, unless it is already there
const addUiToFormatDirs = (
  content: string,
  match: RegExpMatchArray,
  { AppNameSnake, uiName }: { AppNameSnake: string; uiName: string },
) => {
  const existingDirs = match[1],
    newDirs = `${existingDirs}, "${AppNameSnake}_${uiName}"`;

  // Add new UI if not already there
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
    injections: Injection[] = [
      // Add UI to String.contains? check in Enum.split_with
      [
        InjectType.REPLACE,
        /(String\.contains\?\(path, "apps\/[^"]+"\) \|\|)/,
        `$1 String.contains?(path, "apps/${AppNameSnake}_${uiName}") ||`,
      ],
      // Update regex pattern to include new UI
      [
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
      // Add UI to format_dirs array
      [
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
    ];

  return inject_file({ file, injections }, "inject_ui_to_custom_formatter");
};

export { inject_ui_to_custom_formatter };
