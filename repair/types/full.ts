/**
 * Full file repair: queries the LLM with the targets and context, then writes the repaired code back to the file.
 *
 * @module repair/types/full
 * @example
 * ```ts
 * import fullFileRepair from "@/repair/types/full";
 * await fullFileRepair(await repairFn, params);
 * ```
 */
import { readFile, writeFile } from "fs/promises";
import { resolve } from "@/utils/path";
import { getContext, getTarget, repairFn, RepairI } from "../";
import { log } from "@/utils/logger";
import { API_Fn } from "../adapters";

type QueryInputs = {
  prompt: string;
  context: Awaited<ReturnType<typeof getContext>>;
  output: string[];
};

const queryTargets = (
  query: API_Fn,
  targets: Awaited<ReturnType<typeof getTarget>>,
  { prompt, context, output }: QueryInputs,
) => {
  log({ level: 9, color: "YELLOW" }, "Resolved:", { targets, context });
  return Promise.all(
    targets.map(async (target) => {
      const queryParams = {
        prompt,
        context: context || [],
        target: target,
        output: output || [],
      };
      log({ level: 8, color: "YELLOW" }, "Reduced params:", { queryParams });
      return query(queryParams);
    }),
  );
};

const fullFileRepair = async (query: API_Fn, params: RepairI) => {
  log(
    { level: 6, color: "YELLOW" },
    "fullFileRepair1",
    { ...params },
    await Promise.all(params.context || []),
  );
  if (!(await repairFn)) {
    log(
      { level: 1, color: "RED" },
      "llm not selected or no adapter found for the selected llm",
      "immutable -settings llm: openai openai: MY-OPENAI-KEY",
    );
    return null;
  }
  log({ level: 7, color: "GREEN" }, "Params: ", { ...params });
  let { prompt, output } = params;
  prompt ||= "";
  output ||= [];

  const targets = await getTarget(params),
    context = await getContext(params),
    updates = await queryTargets(query, targets, { prompt, context, output }),
    results = (await Promise.all(updates)).map((r) => r?.result),
    fileContent = await readFile(resolve(params.dir || ""), "utf-8"),
    fileContentWithUpdates = targets.reduce(
      (acc, target, i) => acc.replace(target, results[i] || target),
      fileContent,
    );
  log({ level: 9 }, { fileContentWithUpdates });
  return writeFile(resolve(params.dir || ""), fileContentWithUpdates, "utf-8");
};

export default fullFileRepair;
