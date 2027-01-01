/**
 * Parses command flags (-sqlite, -cache, -quick, -agents, -cloud, -public, -force, -process_on, -env, db aspects) and the positional args left after them.
 *
 * @module utils/flags
 * @example
 * ```ts
 * import { parseFlags, positionalArgs } from "@/utils/flags";
 * const { db, cache, quick } = parseFlags(args),
 *   [name] = positionalArgs(args);
 * ```
 */
import { commaList } from "./comma_list";
import { Database } from "./database";
import type { DbAspect } from "./db_names";

type Flags = {
  db: Database;
  cache: boolean;
  quick: boolean;
  isPublic: boolean;
  force: boolean;
  agents: string[];
  aspects: DbAspect[];
  cloud?: string;
  processOn?: string;
  env?: string;
};

const DEFAULT_FLAGS: Flags = {
  db: "postgres",
  cache: false,
  quick: false,
  isPublic: false,
  force: false,
  agents: ["claude"],
  aspects: [],
};

const FLAGS: Record<string, Partial<Flags>> = {
  "-sqlite": { db: "sqlite" },
  "-cache": { cache: true },
  "-quick": { quick: true },
  "-public": { isPublic: true },
  "-force": { force: true },
};

/** add_db aspects add up: -time_series -vector */
const ASPECT_FLAGS: Record<string, DbAspect> = {
  "-time_series": "time_series",
  "-timeseries": "time_series",
  "-vector": "vector",
};

/** Flags that take the next arg as their value */
const VALUE_FLAGS: Record<string, (value: string) => Partial<Flags>> = {
  "-agents": (value) => ({ agents: commaList(value.toLowerCase()) }),
  "-cloud": (value) => ({ cloud: value.trim().toLowerCase() }),
  "-process_on": (value) => ({ processOn: value.trim().toLowerCase() }),
  "-env": (value) => ({ env: value.trim().toLowerCase() }),
};

const isFlag = (arg: string) => arg in FLAGS || arg in VALUE_FLAGS || arg in ASPECT_FLAGS;

const isFlagValue = (args: string[], index: number) => index > 0 && args[index - 1] in VALUE_FLAGS;

const parseFlag =
  (args: string[]) =>
  (flags: Flags, arg: string, index: number): Flags => {
    const parseValue = VALUE_FLAGS[arg],
      value = args[index + 1],
      aspect = ASPECT_FLAGS[arg];
    if (parseValue) return value && !isFlag(value) ? { ...flags, ...parseValue(value) } : flags;
    if (aspect)
      return flags.aspects.includes(aspect)
        ? flags
        : { ...flags, aspects: [...flags.aspects, aspect] };
    return { ...flags, ...FLAGS[arg] };
  };

const parseFlags = (args: string[]): Flags => args.reduce(parseFlag(args), DEFAULT_FLAGS);

/** Args without known flags or their values, so flags can go anywhere on the command line */
const positionalArgs = (args: string[]) =>
  args.filter((arg, index) => !isFlag(arg) && !isFlagValue(args, index));

export { parseFlags, positionalArgs };
export type { Flags };
