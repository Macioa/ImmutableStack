import fs from "fs";
import { join } from "@/utils/path";
import { inject_file, Injection, InjectType as T } from "..";
import { AppData } from "@/readers/get_app_data";
import { PACKAGES } from "./inject_components_config";

const DEP_MANAGER = `{:imm_dep_manager, github: "Macioa/imm_dep_manager"}`;
const DEPS_BLOCK = /(defp deps do\s*\n\s*\[)([\s\S]*?)(\n\s*\]\s*\n\s*end)/;

// A dependency and the comment lines above it
type Entry = { comments: string[]; dep: string };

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
      { done: [], comments: [] }
    ).done;

const name = ({ dep }: Entry) => (dep.match(/^\{:(\w+)/) || [])[1];

// Umbrella apps, test and dev tools, and imm_dep_manager itself stay in the app's mix.exs
const staysInApp = ({ dep }: Entry) => /in_umbrella|only:|:imm_dep_manager/.test(dep);

const render = (list: Entry[], indent: string) =>
  list.map(({ comments, dep }, i) => [...comments, `${dep}${i < list.length - 1 ? "," : ""}`].map((l) => `${indent}${l}`).join("\n")).join("\n");

// The packages list's items: from `packages: [` to its matching `]`
const packagesRange = (content: string) => {
  const start = content.indexOf("[", content.indexOf("packages:", content.indexOf(PACKAGES)));
  const end = [...content.slice(start)].reduce<{ depth: number; at: number }>(
    (acc, char, i) => {
      if (acc.at >= 0) return acc;
      const depth = acc.depth + (char === "[" ? 1 : char === "]" ? -1 : 0);
      return { depth, at: depth === 0 ? start + i : -1 };
    },
    { depth: 0, at: -1 }
  ).at;
  return { start, end };
};

const umbrellaApps = (UmbrellaDir: string) =>
  fs
    .readdirSync(join(UmbrellaDir, "apps"))
    .map((app) => join(UmbrellaDir, "apps", app, "mix.exs"))
    .filter((file) => fs.existsSync(file));

// Each app keeps only what stays in the app, plus imm_dep_manager
const moveOut = (moved: Entry[]) => (content: string) => {
  const match = content.match(DEPS_BLOCK);
  if (!match) return content;
  const list = entries(match[2]);
  moved.push(...list.filter((e) => !staysInApp(e)));
  // imm_dep_manager last, so the lines other injectors anchor on keep their trailing comma
  const kept = [...list.filter((e) => staysInApp(e) && name(e) !== "imm_dep_manager"), { comments: [], dep: DEP_MANAGER }];
  return content.replace(DEPS_BLOCK, `$1\n${render(kept, "      ")}$3`);
};

// The first declaration of a package wins
const moveIn = (moved: Entry[]) => (content: string) => {
  if (!content.includes(PACKAGES)) return content;
  const { start, end } = packagesRange(content);
  const existing = entries(content.slice(start + 1, end));
  const all = [...existing, ...moved].filter((e, i, list) => list.findIndex((o) => name(o) === name(e)) === i);
  return `${content.slice(0, start + 1)}\n${render(all, "    ")}\n  ${content.slice(end)}`;
};

// Every umbrella app's packages go to config :imm_dep_manager, packages: [...], so a component's
// release build can declare only the packages its code reaches. Run after anything adds packages.
const inject_packages_to_dep_manager = async ({ UmbrellaDir }: AppData) => {
  const moved: Entry[] = [];
  const apps = await umbrellaApps(UmbrellaDir || "").reduce<Promise<unknown[]>>(
    async (done, file) => [
      ...(await done),
      await inject_file({ file, injections: [[T.REPLACE, /[\s\S]*/, moveOut(moved)]] as Injection[], formatFirst: true }, "move_packages_out"),
    ],
    Promise.resolve([])
  );
  const config = await inject_file(
    { file: join(UmbrellaDir || "", "config/config.exs"), injections: [[T.REPLACE, /[\s\S]*/, moveIn(moved)]] as Injection[] },
    "move_packages_in"
  );
  return [...apps, config];
};

export { inject_packages_to_dep_manager };
