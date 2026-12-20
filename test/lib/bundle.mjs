/**
 * Pulls this OS's dependency bundle from the install kit's release, checks it, and puts its
 * dependencies into the cache `immutable -init -cache` reads.
 *
 * @module test/lib/bundle
 * @example
 * ```js
 * import { pullBundle, injectCache } from "./bundle.mjs";
 * await pullBundle();
 * await injectCache();
 * ```
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { x as extract } from "tar";
import { isWindows, toolchain } from "./exec.mjs";
import { BUNDLE_DIR, CACHE_DIR } from "./paths.mjs";

const BASE_URL =
  process.env.IMM_STACK_BUNDLE_URL ||
  "https://github.com/Macioa/imm_stack_install/releases/download/bundles";
const OS = { win32: "windows", darwin: "darwin", linux: "linux" };
const ARCH = { x64: "amd64", arm64: "arm64" };
const STAMP = join(BUNDLE_DIR, ".sha256");

const bundleName = () => {
  const os = OS[process.platform],
    arch = ARCH[process.arch];
  if (!os || !arch) throw new Error(`No bundle for ${process.platform} ${process.arch}`);
  return `imm_stack_bundle_${os}_${arch}.tar.gz`;
};

const get = async (url) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`GET ${url}: ${response.status}`);
  return response;
};

/** Unpacks while downloading, hashing the same bytes on the way through */
const download = async (url) => {
  const hash = createHash("sha256"),
    { body } = await get(url),
    hashed = new Transform({
      transform: (chunk, _encoding, done) => {
        hash.update(chunk);
        done(null, chunk);
      },
    });
  await pipeline(Readable.fromWeb(body), hashed, extract({ cwd: BUNDLE_DIR }));
  return hash.digest("hex");
};

/** Erlang remembers where it was built, so it is told its new folder */
const relocateWindows = () => {
  const root = toolchain("erlang"),
    erts = readdirSync(root).find((name) => name.startsWith("erts-")),
    bin = join(root, erts, "bin"),
    escaped = (path) => path.replace(/\\/g, "\\\\"),
    ini = `[erlang]\r\nBindir=${escaped(bin)}\r\nProgname=erl\r\nRootdir=${escaped(root)}\r\n`;
  [bin, join(root, "bin")].forEach((dir) => writeFileSync(join(dir, "erl.ini"), ini));
};

/** macOS builds without an Install script find their folder by themselves */
const relocateUnix = () => {
  const roots = [toolchain("erlang", "lib", "erlang"), toolchain("erlang")],
    root = roots.find((dir) => existsSync(join(dir, "Install"))),
    { status } = root
      ? spawnSync(join(root, "Install"), ["-minimal", root], { cwd: root })
      : { status: 0 };
  if (status !== 0) throw new Error("Could not set up the bundled Erlang");
};

/** Downloads the bundle unless the published one is already unpacked */
const pullBundle = async () => {
  const name = bundleName(),
    sums = await (await get(`${BASE_URL}/${name}.sha256`)).text(),
    [want] = sums.trim().split(/\s+/),
    current = existsSync(STAMP) && readFileSync(STAMP, "utf8") === want;
  if (current) return `${name}, already downloaded and current`;

  rmSync(BUNDLE_DIR, { recursive: true, force: true });
  mkdirSync(BUNDLE_DIR, { recursive: true });
  if ((await download(`${BASE_URL}/${name}`)) !== want)
    throw new Error(`${name}: checksum does not match`);
  (isWindows ? relocateWindows : relocateUnix)();
  writeFileSync(STAMP, want);
  return `${name}, checksum matches`;
};

const copyInto = (from, to) => {
  mkdirSync(to, { recursive: true });
  cpSync(from, to, { recursive: true, preserveTimestamps: true, verbatimSymlinks: true });
};

/** Fills a new cache with the bundle's mix deps, compiled deps and pnpm store */
const injectCache = async ({ database = "sqlite" } = {}) => {
  const { toolchain: key } = JSON.parse(readFileSync(join(BUNDLE_DIR, "bundle.json"), "utf8")),
    mixDeps = join(CACHE_DIR, "mix_deps", database);
  rmSync(CACHE_DIR, { recursive: true, force: true });
  copyInto(join(BUNDLE_DIR, "mix_deps"), mixDeps);
  copyInto(join(BUNDLE_DIR, "mix_build", key), join(CACHE_DIR, "mix_build", key, database));
  copyInto(join(BUNDLE_DIR, "pnpm_store"), join(CACHE_DIR, "pnpm_store"));
  return `${readdirSync(mixDeps).length} Elixir packages and the pnpm store`;
};

export { pullBundle, injectCache };
