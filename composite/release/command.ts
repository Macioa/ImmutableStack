/**
 * The release command's operations: arg checks, writing the release, its warnings and its log.
 *
 * @module composite/release/command
 * @example
 * ```ts
 * import { exit_if_bad_release_args, run_release } from "@/composite/release/command";
 * exit_if_bad_release_args(args, usage);
 * await run_release(appData, { env: "prod", names: "web,api", cloud: "gcp", platform: "android" });
 * ```
 */
import { release, PLATFORMS, type Platform, type ReleaseOpts } from "@/composite/release/release";
import {
  CLOUDS,
  type Cloud,
  timeSeriesUnsupported,
  timeSeriesWarning,
} from "@/generators/release/terraform/tf_common";
import { queueWarnings } from "@/generators/release/terraform/tf_queues";
import type { Release } from "@/generators/release/gen_release_dockerfile";
import { AppData } from "@/readers/get_app_data";
import { exitWithUsage, fail, isEnvName } from "@/utils/command";
import { setUmbrellaDirCache, writeLog } from "@/utils/history_cache";
import { log } from "@/utils/logger";

/** release's options as typed on the command line, before the names, cloud and platform are checked */
type RunReleaseArgs = Omit<ReleaseOpts, "names" | "cloud" | "platform"> & {
  env: string;
  names: string;
  cloud?: string;
  platform: string;
};

const exit_if_bad_release_args = (
  { env, cloud, platform, isPublic, force }: RunReleaseArgs,
  usage: string[],
) => {
  if (!isEnvName(env)) return exitWithUsage(usage);
  if ((isPublic || force) && !cloud)
    return fail(`-public and -force change a release's Terraform: add -cloud ${CLOUDS.join("|")}`);
  if (cloud && !CLOUDS.includes(cloud as Cloud))
    return fail(`-cloud must be one of: ${CLOUDS.join(", ")}`);
  if (!PLATFORMS.includes(platform as Platform))
    return fail(`The platform must be one of: ${PLATFORMS.join(", ")}`);
  return true;
};

const warn_unsupported_time_series = (
  cloud: Cloud,
  components: Parameters<typeof timeSeriesUnsupported>[1],
) =>
  timeSeriesUnsupported(cloud, components).forEach((db) =>
    log({ level: 1, color: "YELLOW" }, `\nWARNING: ${timeSeriesWarning(cloud, db)}`),
  );

const warn_queues_missing_from_terraform = (appData: AppData, releaseData: Release, cloud: Cloud) =>
  queueWarnings(appData, releaseData, cloud).forEach((warning) =>
    log({ level: 1, color: "YELLOW" }, `\nWARNING: ${warning}`),
  );

const run_release = async (
  appData: AppData,
  { env, names, cloud, platform, ...options }: RunReleaseArgs,
) => {
  const _cache = setUmbrellaDirCache(appData.UmbrellaDir),
    { releaseData, files, error, notes } = await release(appData, env, {
      names: names.split(",").filter(Boolean),
      cloud: cloud as Cloud,
      platform: platform as Platform,
      ...options,
    });
  if (!releaseData.components.length) return fail(`No components match: ${names}`);
  if (error) return fail(error);
  if (notes.length) return log({ level: 1, color: "GREEN" }, `\n${notes.join("\n")}\n`);
  writeLog(appData.UmbrellaDir, `release_${env}`);
  warn_unsupported_time_series(cloud as Cloud, releaseData.components);
  if (cloud) warn_queues_missing_from_terraform(appData, releaseData, cloud as Cloud);

  log(
    { level: 1, color: "GREEN" },
    files.length
      ? `\n\nRelease written:\n${files.map((f) => `  ${f}`).join("\n")}\n`
      : `\n\nRelease files already exist for ${env}: left as they are.${cloud ? " -force rewrites main.tf." : ""}\n`,
  );
};

export { exit_if_bad_release_args, run_release };
