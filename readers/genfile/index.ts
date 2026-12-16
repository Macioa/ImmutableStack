/**
 * Reads a genfile: its generator config, its entity types and their type equivalents, plus the app data, and reports what was found.
 *
 * @module readers/genfile/index
 * @example
 * ```ts
 * import { readGenFile } from "@/readers/genfile";
 * const genData = await readGenFile(".genfile_post.ts");
 * ```
 */
import * as fs from "fs";

import { getAppData } from "@/readers/get_app_data";
import { ImmutableGenerator, GenTypes } from "@/commands/immutable_gen";
import { getGenerator } from "./generator";
import { getTypeEquivalents, readAllTypes } from "./typedict";
import { genTarget } from "./gen_target";
import { getNamesFromSingularSnakeCase as getNames } from "@/utils/string";
import { log, pause } from "@/utils/logger";

type GenData = {
  generator: ImmutableGenerator;
  genTypes: GenTypes;
};

const reportGenFile = async ({
  fileContent,
  typeDict,
  genFileParsed,
  AppData,
}: {
  fileContent: string;
  typeDict: ReturnType<typeof getTypeEquivalents>;
  genFileParsed: ImmutableGenerator;
  AppData: NonNullable<Awaited<ReturnType<typeof getAppData>>>;
}): Promise<GenData> => {
  const generator = {
      ...genFileParsed,
      name: getNames(genFileParsed?.name as unknown as string) || {},
      AppData,
      target: genTarget(AppData, genFileParsed),
    } as ImmutableGenerator,
    _found = log({ level: 3, color: "BLUE" }, `Found app:`),
    _app = await log({ level: 3, color: "GREEN" }, `      ${generator.AppData.AppNameCamel}`),
    _generator = await log({ level: 3, color: "BLUE" }, "Generator: \n", generator),
    gen = generator.generate,
    genLists: [string, string[] | undefined][] = [
      ["ControllerRoutes", gen.http_controller?.routes],
      ["ContextFunctions", gen.context?.apiFunctions],
      ["Requests", gen.requests?.requestFunctions],
      ["Reducers", gen.stateSlice?.reducers],
      ["Selectors", gen.stateSlice?.selectors],
    ],
    _listed = genLists.forEach(([name, array]) =>
      log({ level: 3, color: "YELLOW" }, `${name}:`, array),
    ),
    _paused = await pause(2),
    genTypes = readAllTypes(fileContent, typeDict),
    _types = await log({ level: 3, color: "BLUE" }, "TypeDict: \n", genTypes);

  return { generator, genTypes } as GenData;
};

const readGenFile = async (filePath: string): Promise<GenData> => {
  const fileContent = fs.readFileSync(filePath, "utf8"),
    _reading = log({ level: 3, color: "BLUE" }, `\nReading genfile: ${filePath}`),
    _analyzing = log({ level: 5 }, "Analyzing types..."),
    typeDict = getTypeEquivalents(fileContent),
    _generator = log({ level: 5 }, "Reading generator..."),
    genFileParsed = (await getGenerator(fileContent)) as unknown as ImmutableGenerator,
    AppData = await getAppData();
  if (!AppData) throw new Error("AppData not found");
  return reportGenFile({ fileContent, typeDict, genFileParsed, AppData });
};

export { readGenFile };
