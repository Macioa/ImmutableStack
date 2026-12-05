import { exitOnError } from "@/utils/exit";
import { release, PLATFORMS, type Platform } from "@/composite/release/release";
import {
  CLOUDS,
  type Cloud,
  timeSeriesUnsupported,
  timeSeriesWarning,
} from "@/generators/release/terraform/tf_common";
import { getAppData, AppData } from "@/readers/get_app_data";
import { setUmbrellaDirCache, writeLog } from "@/utils/history_cache";
import { log, setLogLevel } from "@/utils/logger";
import { applyPinnedVersions } from "@/utils/versions";
import { parseFlags, positionalArgs } from "@/utils/flags";

setLogLevel(3);
applyPinnedVersions(__dirname);

const USAGE = [
  "Usage: immutable -release <env> [component,...] [android|ios] [-cloud gcp|aws|azure]",
  "Example: immutable -release prod                      # every component but the mobile apps",
  "Example: immutable -release staging web,auth,auth_db -cloud gcp",
  "Example: immutable -release prod mobile               # a mobile app on its own, for Android (the default)",
  "Example: immutable -release prod mobile ios           # the steps to build it for iOS on a Mac",
];

const fail = (message: string) => (console.error(message), process.exit(1));

type ReleaseArgs = { env: string; names: string; cloud?: string; platform: string };

const release_app = async (appData: AppData, { env, names, cloud, platform }: ReleaseArgs) => {
  const _cache = setUmbrellaDirCache(appData.UmbrellaDir),
    { releaseData, files, error, notes } = await release(appData, env, {
      names: names.split(",").filter(Boolean),
      cloud: cloud as Cloud,
      platform: platform as Platform,
    });
  if (!releaseData.components.length) return fail(`No components match: ${names}`);
  if (error) return fail(error);
  if (notes.length) return log({ level: 1, color: "GREEN" }, `\n${notes.join("\n")}\n`);
  writeLog(appData.UmbrellaDir, `release_${env}`);
  timeSeriesUnsupported(cloud as Cloud, releaseData.components).forEach((db) =>
    log({ level: 1, color: "YELLOW" }, `\nWARNING: ${timeSeriesWarning(cloud as Cloud, db)}`),
  );

  log(
    { level: 1, color: "GREEN" },
    files.length
      ? `\n\nRelease written:\n${files.map((f) => `  ${f}`).join("\n")}\n`
      : `\n\nRelease files already exist for ${env}: left as they are.\n`,
  );
};

const find_app_and_release = async (args: ReleaseArgs) => {
  const appData = (await getAppData()) as AppData;
  if (!appData)
    return fail(
      "Could not find umbrella project. Please run this command from the umbrella root directory.",
    );
  return release_app(appData, args);
};

const main = async () => {
  const argv = process.argv.slice(2),
    { cloud } = parseFlags(argv),
    [env, names = "", platform = "android"] = positionalArgs(argv).map((arg) => arg.toLowerCase());
  if (!env || !/^[a-z0-9_]+$/.test(env)) return fail(USAGE.join("\n"));
  if (cloud && !CLOUDS.includes(cloud as Cloud))
    return fail(`-cloud must be one of: ${CLOUDS.join(", ")}`);
  if (!PLATFORMS.includes(platform as Platform))
    return fail(`The platform must be one of: ${PLATFORMS.join(", ")}`);
  return find_app_and_release({ env, names, cloud, platform });
};

main().catch(exitOnError);
