/**
 * Moves every umbrella app's packages from its mix.exs to its group in config :imm_dep_manager, packages, so a component's release declares only the packages its code reaches. Run after anything adds packages.
 *
 * @module injectors/release/inject_packages_to_dep_manager
 * @example
 * ```ts
 * import { inject_packages_to_dep_manager } from "@/injectors/release/inject_packages_to_dep_manager";
 * await inject_packages_to_dep_manager(appData);
 * ```
 */
import fs from "fs";
import { immLibDep } from "@/utils/imm_libs";
import path from "path";
import { join } from "@/utils/path";
import { inject_file, Injection, InjectType as T } from "..";
import { AppData } from "@/readers/get_app_data";
import { PACKAGES } from "./inject_components_config";
import { format, isPendingFormat } from "@/utils/format";

const DEP_MANAGER = immLibDep("imm_dep_manager");
const DEPS_BLOCK = /(defp deps do\s*\n\s*\[)([\s\S]*?)(\n\s*\]\s*\n\s*end)/;

// A dependency and the comment lines above it
type Entry = { comments: string[]; dep: string };
// An app's packages, in config :imm_dep_manager, packages: [app: [...]]
type Group = { app: string; list: Entry[] };

const entries = (block: string): Entry[] =>
  block
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length)
    .reduce<{ done: Entry[]; comments: string[] }>(
      ({ done, comments }, line) =>
        line.startsWith("#")
          ? { done, comments: [...comments, line] }
          : { done: [...done, { comments, dep: line.replace(/,$/, "") }], comments: [] },
      { done: [], comments: [] },
    ).done;

const name = ({ dep }: Entry) => (dep.match(/^\{:(\w+)/) || [])[1];

// Umbrella apps, test and dev tools, and imm_dep_manager itself stay in the app's mix.exs
const staysInApp = ({ dep }: Entry) => /in_umbrella|only:|:imm_dep_manager/.test(dep);

const render = (list: Entry[], indent: string) =>
  list
    .map(({ comments, dep }, i) =>
      [...comments, `${dep}${i < list.length - 1 ? "," : ""}`]
        .map((l) => `${indent}${l}`)
        .join("\n"),
    )
    .join("\n");

const renderGroups = (groups: Group[]) =>
  groups
    .map(
      ({ app, list }, i) =>
        `    ${app}: [\n${render(list, "      ")}\n    ]${i < groups.length - 1 ? "," : ""}`,
    )
    .join("\n");

// How far each bracket moves the depth
const BRACKET_STEP: Record<string, number> = { "[": 1, "]": -1 };

// The index of the bracket that closes the one at `open`
const closing = (text: string, open: number) =>
  [...text.slice(open)].reduce<{ depth: number; at: number }>(
    (acc, char, i) => {
      if (acc.at >= 0) return acc;
      const depth = acc.depth + (BRACKET_STEP[char] ?? 0);
      return { depth, at: depth === 0 ? open + i : -1 };
    },
    { depth: 0, at: -1 },
  ).at;

// The packages list: from `packages: [` to its matching `]`
const packagesRange = (content: string) => {
  const start = content.indexOf("[", content.indexOf("packages:", content.indexOf(PACKAGES)));
  return { start, end: closing(content, start) };
};

// The group a matched `app: [` opens, then the groups after it
const groupsFrom = (text: string, match: RegExpMatchArray, index: number): Group[] => {
  const open = index + match[0].length - 1,
    close = closing(text, open);
  return [
    { app: match[1], list: entries(text.slice(open + 1, close)) },
    ...groups(text.slice(close + 1)),
  ];
};

// `app: [ ... ]` groups, in order
const groups = (text: string): Group[] => {
  const match = text.match(/(\w+):\s*\[/);
  if (!match || match.index === undefined) return [];
  return groupsFrom(text, match, match.index);
};

const umbrellaApps = (UmbrellaDir: string) =>
  fs
    .readdirSync(join(UmbrellaDir, "apps"))
    .map((app) => join(UmbrellaDir, "apps", app, "mix.exs"))
    .filter((file) => fs.existsSync(file));

// Its packages go to `moved`; the deps block keeps the rest, plus imm_dep_manager
const keepInApp = (
  content: string,
  match: RegExpMatchArray,
  { moved, app }: { moved: Group[]; app: string },
) => {
  const list = entries(match[2]),
    _moved = moved.push({ app, list: list.filter((e) => !staysInApp(e)) }),
    keptWithDepManagerLastSoAnchorLinesKeepTrailingComma = [
      ...list.filter((e) => staysInApp(e) && name(e) !== "imm_dep_manager"),
      { comments: [], dep: DEP_MANAGER },
    ];
  return content.replace(
    DEPS_BLOCK,
    `$1\n${render(keptWithDepManagerLastSoAnchorLinesKeepTrailingComma, "      ")}$3`,
  );
};

// Each app keeps only what stays in the app, plus imm_dep_manager; its packages go to its group
const moveOut = (moved: Group[], app: string) => (content: string) => {
  const match = content.match(DEPS_BLOCK);
  if (!match) return content;
  return keepInApp(content, match, { moved, app });
};

// The entries of `list` not already in `current`, each name once
const newEntries = (current: Group | undefined, list: Group["list"]) => {
  const known = (current?.list || []).map(name);
  return list.filter(
    (e, i) => !known.includes(name(e)) && list.findIndex((o) => name(o) === name(e)) === i,
  );
};

// Moved packages join their app's group; a package already in the group stays as it is
const merge = (existing: Group[], moved: Group[]): Group[] =>
  moved
    .reduce((all, { app, list }) => {
      const current = all.find((g) => g.app === app),
        added = newEntries(current, list);
      return current
        ? all.map((g) => (g.app === app ? { app, list: [...g.list, ...added] } : g))
        : [...all, { app, list: added }];
    }, existing)
    .filter(({ list }) => list.length);

const moveIn = (moved: Group[]) => (content: string) => {
  if (!content.includes(PACKAGES)) return content;
  const { start, end } = packagesRange(content),
    all = merge(groups(content.slice(start + 1, end)), moved);
  return `${content.slice(0, start + 1)}\n${renderGroups(all)}\n  ${content.slice(end)}`;
};

// Every umbrella app's packages go to its group in config :imm_dep_manager, packages: [app: [...]],
// so a component's release build can declare only the packages its code reaches, and knows which
// app declared each one. Run after anything adds packages.
const inject_packages_to_dep_manager = async ({ UmbrellaDir }: AppData) => {
  const moved: Group[] = [],
    files = umbrellaApps(UmbrellaDir || ""),
    _formatBeforeMovesSinceFormattingCompilesUmbrella = await files
      .filter(isPendingFormat)
      .reduce(
        (done, file) => done.then(() => format(file, { force: true })),
        Promise.resolve(true),
      ),
    apps = await files.reduce<Promise<unknown[]>>(
      async (done, file) => [
        ...(await done),
        await inject_file(
          {
            file,
            injections: [
              [T.REPLACE, /[\s\S]*/, moveOut(moved, path.basename(path.dirname(file)))],
            ] as Injection[],
          },
          "move_packages_out",
        ),
      ],
      Promise.resolve([]),
    ),
    config = await inject_file(
      {
        file: join(UmbrellaDir || "", "config/config.exs"),
        injections: [[T.REPLACE, /[\s\S]*/, moveIn(moved)]] as Injection[],
      },
      "move_packages_in",
    );
  return [...apps, config];
};

export { inject_packages_to_dep_manager };
