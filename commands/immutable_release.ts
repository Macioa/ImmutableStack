/**
 * Writes release files for an environment: docker/build/<env>/<env>__<components>.dockerfile,
 * plus terraform with -cloud. Existing release files are left as they are; -force
 * rewrites main.tf alone. -public lets anyone call the release's APIs once deployed. Mobile apps are
 * released on their own, for android (the default) or ios. Run from the umbrella root.
 *
 * Usage: immutable -release <env> [component,...] [android|ios] [-cloud gcp|aws|azure [-public] [-force]]
 *
 * @module commands/immutable_release
 * @example
 * ```sh
 * immutable -release prod
 * immutable -release staging web,auth,auth_db -cloud gcp
 * immutable -release prod web,partner,graphql -cloud aws -public -force
 * immutable -release prod mobile ios
 * ```
 */
import { exitOnError } from "@/utils/exit";
import { setLogLevel } from "@/utils/logger";
import { applyPinnedVersions } from "@/utils/versions";
import { parseFlags, positionalArgs } from "@/utils/flags";
import { requireUmbrella } from "@/utils/command";
import { exit_if_bad_release_args, run_release } from "@/composite/release/command";

setLogLevel(3);
applyPinnedVersions(__dirname);

const USAGE = [
  "Usage: immutable -release <env> [component,...] [android|ios] [-cloud gcp|aws|azure [-public] [-force]]",
  "Example: immutable -release prod                      # every component but the mobile apps",
  "Example: immutable -release staging web,auth,auth_db -cloud gcp",
  "Example: immutable -release prod web,partner -cloud aws -public   # anyone may call its APIs",
  "Example: immutable -release prod web,partner -cloud aws -force    # rewrite its main.tf",
  "Example: immutable -release prod mobile               # a mobile app on its own, for Android (the default)",
  "Example: immutable -release prod mobile ios           # the steps to build it for iOS on a Mac",
];

const argv = process.argv.slice(2),
  { cloud, isPublic, force } = parseFlags(argv),
  [env, names = "", platform = "android"] = positionalArgs(argv).map((arg) => arg.toLowerCase());

const main = async () => {
  const args = { env, names, cloud, platform, isPublic, force },
    _valid = exit_if_bad_release_args(args, USAGE),
    appData = await requireUmbrella();
  return run_release(appData, args);
};

main().catch(exitOnError);
