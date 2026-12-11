/**
 * Seeds a project's mix.lock and apps/pnpm-lock.yaml from the known-good locks ImmutableStack ships,
 * so every install resolves the tested versions. Only missing entries are added: versions the
 * project already locked, e.g. after mix deps.update, are kept. mix.lock gets just the declared deps
 * and what they need; pnpm prunes what its packages do not use.
 *
 * @module utils/known_good_locks
 * @example
 * ```ts
 * import { seed_known_good_locks } from "@/utils/known_good_locks";
 * seed_known_good_locks(appData);
 * await execute({ command: "mix deps.get", dir: appData.UmbrellaDir }, "init_deps");
 * ```
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";

type Entries = Map<string, string>;

const KNOWN_GOOD_DIR = join(__dirname, "known_good");
const MIX_ENTRY = /^ {2}"([^"]+)": (\{.*\}),$/gm;
const DEP_TUPLE = /\{:(\w+), "[^"]*", \[([^\]]*)\]\}/g;
const DECLARED_DEP = /\{:(\w+),/g;
const PNPM_SECTIONS = ["packages", "snapshots"];

const read = (file: string) => (existsSync(file) ? readFileSync(file, "utf8") : "");

const mixEntries = (lock: string): Entries =>
  new Map([...lock.matchAll(MIX_ENTRY)].map(([, name, value]) => [name, value]));

const renderMixLock = (entries: Entries) =>
  `%{\n${[...entries]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, value]) => `  "${name}": ${value},`)
    .join("\n")}\n}\n`;

const requiredDeps = (entry: string) =>
  [...entry.matchAll(DEP_TUPLE)]
    .filter(([, , opts]) => !opts.includes("optional: true"))
    .map(([, name]) => name);

const withRequired = (known: Entries, names: Set<string>, name: string): Set<string> =>
  names.has(name) || !known.has(name)
    ? names
    : requiredDeps(known.get(name) || "").reduce(
        (found, dep) => withRequired(known, found, dep),
        new Set([...names, name]),
      );

const mixFiles = (UmbrellaDir: string) => {
  const appsDir = join(UmbrellaDir, "apps");
  return [
    join(UmbrellaDir, "mix.exs"),
    join(UmbrellaDir, "config", "config.exs"),
    ...(existsSync(appsDir)
      ? readdirSync(appsDir).map((app) => join(appsDir, app, "mix.exs"))
      : []),
  ];
};

const declaredDeps = (UmbrellaDir: string) =>
  mixFiles(UmbrellaDir).flatMap((file) =>
    [...read(file).matchAll(DECLARED_DEP)].map(([, name]) => name),
  );

const seed_mix_lock = (UmbrellaDir: string) => {
  const file = join(UmbrellaDir, "mix.lock"),
    project = mixEntries(read(file)),
    known = mixEntries(read(join(KNOWN_GOOD_DIR, "mix.lock"))),
    needed = declaredDeps(UmbrellaDir).reduce(
      (names, name) => withRequired(known, names, name),
      new Set<string>(),
    ),
    missing = [...needed].filter((name) => !project.has(name));
  if (missing.length)
    writeFileSync(
      file,
      renderMixLock(new Map([...project, ...missing.map((n) => [n, known.get(n) || ""] as const)])),
    );
  return missing;
};

const pnpmSection = (lock: string, section: string) =>
  lock.match(new RegExp(`^${section}:\\n([\\s\\S]*?)(?=^\\S|(?![\\s\\S]))`, "m"))?.[1] || "";

const pnpmBlocks = (sectionText: string): Entries =>
  new Map(
    sectionText
      .split(/\n(?=  \S)/)
      .map((block) => block.replace(/^\n+|\n+$/g, ""))
      .filter(Boolean)
      .map((block) => [block.split("\n")[0], block]),
  );

const withPnpmBlocks = (lock: string, section: string, extra: string[]) =>
  extra.length
    ? lock.replace(new RegExp(`^${section}:\\n`, "m"), `${section}:\n\n${extra.join("\n\n")}\n`)
    : lock;

const missingPnpmBlocks = (project: string, known: string, section: string) => {
  const have = pnpmBlocks(pnpmSection(project, section));
  return [...pnpmBlocks(pnpmSection(known, section))]
    .filter(([key]) => !have.has(key))
    .map(([, block]) => block);
};

const seed_pnpm_lock = (AppDir: string) => {
  const file = join(AppDir, "pnpm-lock.yaml"),
    project = read(file),
    known = read(join(KNOWN_GOOD_DIR, "pnpm-lock.yaml")),
    missing = PNPM_SECTIONS.map((section) => missingPnpmBlocks(project, known, section)),
    seeded = PNPM_SECTIONS.reduce(
      (lock, section, i) => withPnpmBlocks(lock, section, missing[i]),
      project,
    );
  if (!known) return [];
  if (!project) return (writeFileSync(file, known), ["pnpm-lock.yaml"]);
  if (seeded !== project) writeFileSync(file, seeded);
  return missing.flat();
};

const seed_known_good_locks = ({
  UmbrellaDir,
  AppDir,
}: {
  UmbrellaDir: string;
  AppDir: string;
}) => ({
  mix: seed_mix_lock(UmbrellaDir),
  pnpm: seed_pnpm_lock(AppDir),
});

export { seed_known_good_locks, seed_mix_lock, seed_pnpm_lock, mixEntries, renderMixLock };
