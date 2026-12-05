import { exitOnError } from "@/utils/exit";
import { release } from "@/composite/release/release";
import { CLOUDS, type Cloud, timeSeriesUnsupported, timeSeriesWarning } from "@/generators/release/terraform/tf_common";
import { getAppData, AppData } from "@/readers/get_app_data";
import { setUmbrellaDirCache, writeLog } from "@/utils/history_cache";
import { log, setLogLevel } from "@/utils/logger";
import { applyPinnedVersions } from "@/utils/versions";
import { parseFlags, positionalArgs } from "@/utils/flags";

setLogLevel(3);
applyPinnedVersions(__dirname);

const USAGE = [
  "Usage: immutable -release <env> [component,...] [-cloud gcp|aws|azure]",
  "Example: immutable -release prod                      # every component",
  "Example: immutable -release staging web,auth,auth_db -cloud gcp",
];

const fail = (message: string) => (console.error(message), process.exit(1));

const main = async () => {
  const argv = process.argv.slice(2);
  const { cloud } = parseFlags(argv);
  const [env, names = ""] = positionalArgs(argv).map((arg) => arg.toLowerCase());
  if (!env || !/^[a-z0-9_]+$/.test(env)) return fail(USAGE.join("\n"));
  if (cloud && !CLOUDS.includes(cloud as Cloud)) return fail(`-cloud must be one of: ${CLOUDS.join(", ")}`);

  const appData = (await getAppData()) as AppData;
  if (!appData) return fail("Could not find umbrella project. Please run this command from the umbrella root directory.");
  setUmbrellaDirCache(appData.UmbrellaDir);

  const { releaseData, files } = await release(appData, env, { names: names.split(",").filter(Boolean), cloud: cloud as Cloud });
  if (!releaseData.components.length) return fail(`No components match: ${names}`);
  writeLog(appData.UmbrellaDir, `release_${env}`);
  timeSeriesUnsupported(cloud as Cloud, releaseData.components).forEach((db) =>
    log({ level: 1, color: "YELLOW" }, `\nWARNING: ${timeSeriesWarning(cloud as Cloud, db)}`)
  );

  log(
    { level: 1, color: "GREEN" },
    files.length
      ? `\n\nRelease written:\n${files.map((f) => `  ${f}`).join("\n")}\n`
      : `\n\nRelease files already exist for ${env}: left as they are.\n`
  );
};

main().catch(exitOnError);
