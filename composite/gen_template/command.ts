/**
 * The gentemplate command's operations: reading the file and turning it into a template.
 *
 * @module composite/gen_template/command
 * @example
 * ```ts
 * import { run_gen_template } from "@/composite/gen_template/command";
 * await run_gen_template(["animal", "lib/my_app/animals.ex"]);
 * ```
 */
import fs from "fs/promises";
import * as path from "path";
import { AppData, AppNames, getAppData } from "@/readers/get_app_data";
import { log } from "@/utils/logger";
import { getNamesFromSingularSnakeCase as getNames, Names } from "@/utils/string";

/** The entity's names, without singleChar */
const loadNames = (entityName: string) => {
  const names = getNames(entityName) as Names;
  delete names?.singleChar;
  return names;
};

/** Logs the file's code as a string literal template, entity and app names replaced */
const run_gen_template = async ([entityName, fileArg]: string[]) => {
  const filePath = path.resolve(fileArg),
    appData = (await getAppData()) as AppData,
    names = loadNames(entityName),
    fileContent = await fs.readFile(filePath, "utf-8"),
    _started = log({ level: 1, color: "GREEN" }, `Generating from existing code...`),
    _entity = log({ level: 2, color: "BLUE" }, `     Entity: ${entityName}. File: ${filePath}`),
    result = createTemplate(names, appData, fileContent);

  log({ level: 1, color: "GREEN" }, `\n\nResult:\n\n`);
  log({ level: 1, color: "BLUE" }, result);
  log({ level: 1, color: "GREEN" }, `\n\ Complete.`);
};

type NameKey = keyof Names;
type AppKey = keyof AppNames;

/** The file with entity and app names replaced by template placeholders */
const createTemplate = (
  entityNames: Names,
  { AppNameCamel, AppNameSnake, AppNameCaps }: AppData,
  file: string,
): string => {
  const appData: AppNames = { AppNameCamel, AppNameSnake, AppNameCaps },
    entityNameOperations: [string, (str: string) => string][] = Object.keys(entityNames)
      .reverse()
      .map((key) => {
        const value = entityNames[key as NameKey] || "";
        return [`replace_${value}`, (str: string) => str?.replaceAll(value, `\$\{${key}\}`)];
      }),
    appNameOperations: [string, (str: string) => string][] = Object.keys(appData).map((key) => {
      return [
        `replace_${appData[key as AppKey]}`,
        (str: string) => str?.replaceAll(AppNameCamel, `\$\{${key}\}`),
      ];
    }),
    operationResults: { [key: string]: string | object } = {},
    operations: [string, (str: string) => string][] = [
      ["escape_chars", (str) => str?.replace(/\\/g, "\\\\")],
      ...entityNameOperations,
      ...appNameOperations,
      ["result", (str) => str],
    ];

  try {
    const _templated = operations.reduce((acc, [name, fn]) => {
      const newContent = fn(acc as unknown as string);
      operationResults[name] = newContent;
      return newContent;
    }, file);
  } catch (e) {
    console.error("Error generating template from file:");
    console.log("Original String:", file);
    for (let key of Object.keys(operationResults))
      console.log(`${key}:\n`, `${operationResults[key]}`, "\n\n");
    console.error(e);
    throw e;
  }

  return operationResults.result as string;
};

export { run_gen_template };
