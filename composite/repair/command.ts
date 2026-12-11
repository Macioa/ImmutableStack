/**
 * The repair command's operations: repairing the file's targets, then showing the diff.
 *
 * @module composite/repair/command
 * @example
 * ```ts
 * import { run_repair } from "@/composite/repair/command";
 * await run_repair(argv);
 * ```
 */
import { spawn } from "child_process";
import repair, { marked, TARGET_ROUTES, TARGETS } from "@/repair";
import { log } from "@/utils/logger";

interface ARGS {
  file: string;
  entity: string;
  targets: TARGETS[];
  context: string[];
  contexttargets: TARGETS[];
  options: string[];
  [key: string]: any;
}

/** Repairs the targets in the file with AI, then shows the diff and how to revert it */
const run_repair = async (argv: ARGS) => {
  //@ts-ignore
  const { file, entity: _entity, prompt, targets, context, contexttargets, options } = argv,
    _logged = log({ level: 8 }, "Processed Args", {
      file,
      targets,
      context,
      contexttargets,
      options,
      prompt,
    }),
    _result = await repair({
      filename: "",
      prompt: prompt || "Fix the target code in this file.",
      context: (await contextsFromArgs(argv)) || [],
      target: (await targetsFromArgs(argv)) || "",
      dir: file,
      output: [
        "Return the full contents of the file with changes made",
        "do not alter any code except in targets",
        "minimal changes for working code",
      ],
    });

  log({ level: 4, color: "GREEN" }, "Repair complete");
  log({ level: 4, color: "BLUE" }, `           in ${file}`);
  spawn("git", ["--paginate", "diff", file], {
    stdio: "inherit",
  });
  log({ level: 4, color: "GREEN" }, "Revert changes with");
  log({ level: 4, color: "BLUE" }, `           git checkout -- ${file}`);
};

/** The contexts for one entity: one per context target, or its whole state when none are given */
const entityContexts = async (entity: string, contexttargets: string[]): Promise<any[]> => {
  const dirs = await TARGET_ROUTES(entity);
  if (!contexttargets.length)
    return [
      {
        name: entity,
        filename: "",
        dir: Object.values(dirs)[0],
        targets: [/.*/gms],
        desc: `${entity} State Context`,
      },
    ];
  return contexttargets.map((t) => ({
    name: `${entity} ${t}`,
    filename: "",
    dir: dirs[t as keyof typeof dirs] as string,
    targets: [marked({ type: t })],
    desc: `${entity} ${t} Context`,
  }));
};

/** The contexts of every context entity */
const contextsFromArgs = async (args: ARGS) => {
  const { context = [], contexttargets = [] } = args,
    contexts = await Promise.all(context.map((entity) => entityContexts(entity, contexttargets)));
  return contexts.flat();
};

/** The marked targets, or the whole file when none are given */
const targetsFromArgs = async (args: ARGS) => {
  const { targets = [] } = args;
  return targets?.filter((t) => !!t).map((t: string) => marked({ type: t })) || [/.*/gms];
};

export { run_repair };
export type { ARGS };
