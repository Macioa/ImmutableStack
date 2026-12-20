/**
 * Moves every umbrella app's packages from its mix.exs to its group in config :imm_dep_manager, packages, so a component's release declares only the packages its code reaches. Run after anything adds packages.
 *
 * Umbrella apps, test and dev tools, and imm_dep_manager itself stay in the app's mix.exs. A
 * package already in the app's group stays as it is, and the comments above a dependency move with
 * it.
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
import { closingBracket } from "@/utils/brackets";

const DEP_MANAGER = immLibDep("imm_dep_manager");
const DEPS_BLOCK = /(defp deps do\s*\n\s*\[)([\s\S]*?)(\n\s*\]\s*\n\s*end)/;

type CommentedDep = { comments: string[]; dep: string };
type AppPackages = { app: string; list: CommentedDep[] };

const entries = (block: string): CommentedDep[] =>
  block
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length)
    .reduce<{ done: CommentedDep[]; comments: string[] }>(
      ({ done, comments }, line) =>
        line.startsWith("#")
          ? { done, comments: [...comments, line] }
          : { done: [...done, { comments, dep: line.replace(/,$/, "") }], comments: [] },
      { done: [], comments: [] },
    ).done;

const name = ({ dep }: CommentedDep) => (dep.match(/^\{:(\w+)/) || [])[1];

const staysInApp = ({ dep }: CommentedDep) => /in_umbrella|only:|:imm_dep_manager/.test(dep);

const render = (list: CommentedDep[], indent: string) =>
  list
    .map(({ comments, dep }, i) =>
      [...comments, `${dep}${i < list.length - 1 ? "," : ""}`]
        .map((l) => `${indent}${l}`)
        .join("\n"),
    )
    .join("\n");

const renderGroups = (groups: AppPackages[]) =>
  groups
    .map(
      ({ app, list }, i) =>
        `    ${app}: [\n${render(list, "      ")}\n    ]${i < groups.length - 1 ? "," : ""}`,
    )
    .join("\n");

const packagesRange = (content: string) => {
  const start = content.indexOf("[", content.indexOf("packages:", content.indexOf(PACKAGES)));
  return { start, end: closingBracket(content, start) };
};

const groupsStartingAt = (text: string, match: RegExpMatchArray, index: number): AppPackages[] => {
  const open = index + match[0].length - 1,
    close = closingBracket(text, open);
  return [
    { app: match[1], list: entries(text.slice(open + 1, close)) },
    ...groups(text.slice(close + 1)),
  ];
};

const groups = (text: string): AppPackages[] => {
  const match = text.match(/(\w+):\s*\[/);
  if (!match || match.index === undefined) return [];
  return groupsStartingAt(text, match, match.index);
};

const umbrellaApps = (UmbrellaDir: string) =>
  fs
    .readdirSync(join(UmbrellaDir, "apps"))
    .map((app) => join(UmbrellaDir, "apps", app, "mix.exs"))
    .filter((file) => fs.existsSync(file));

const collectPackagesAndKeepRest = (
  content: string,
  match: RegExpMatchArray,
  { moved, app }: { moved: AppPackages[]; app: string },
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

const movePackagesOut = (moved: AppPackages[], app: string) => (content: string) => {
  const match = content.match(DEPS_BLOCK);
  if (!match) return content;
  return collectPackagesAndKeepRest(content, match, { moved, app });
};

const entriesMissingFrom = (current: AppPackages | undefined, list: AppPackages["list"]) => {
  const known = (current?.list || []).map(name);
  return list.filter(
    (e, i) => !known.includes(name(e)) && list.findIndex((o) => name(o) === name(e)) === i,
  );
};

const mergeIntoExistingGroups = (existing: AppPackages[], moved: AppPackages[]): AppPackages[] =>
  moved
    .reduce((all, { app, list }) => {
      const current = all.find((g) => g.app === app),
        added = entriesMissingFrom(current, list);
      return current
        ? all.map((g) => (g.app === app ? { app, list: [...g.list, ...added] } : g))
        : [...all, { app, list: added }];
    }, existing)
    .filter(({ list }) => list.length);

const movePackagesIn = (moved: AppPackages[]) => (content: string) => {
  if (!content.includes(PACKAGES)) return content;
  const { start, end } = packagesRange(content),
    all = mergeIntoExistingGroups(groups(content.slice(start + 1, end)), moved);
  return `${content.slice(0, start + 1)}\n${renderGroups(all)}\n  ${content.slice(end)}`;
};

const inject_packages_to_dep_manager = async ({ UmbrellaDir }: AppData) => {
  const moved: AppPackages[] = [],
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
              [T.REPLACE, /[\s\S]*/, movePackagesOut(moved, path.basename(path.dirname(file)))],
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
        injections: [[T.REPLACE, /[\s\S]*/, movePackagesIn(moved)]] as Injection[],
      },
      "move_packages_in",
    );
  return [...apps, config];
};

export { inject_packages_to_dep_manager };
