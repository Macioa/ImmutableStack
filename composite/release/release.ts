/**
 * Writes the release files for an environment and the named components, in declaration order.
 * When no component matches, nothing is written.
 *
 * @module composite/release/release
 * @example
 * ```ts
 * import { release } from "@/composite/release/release";
 * const { files, notes } = await release(appData, "prod", { names: ["web"], cloud: "gcp" });
 * ```
 */
import { AppData } from "@/readers/get_app_data";
import { get_components, type Component } from "@/readers/get_components";
import { gen_release_dockerfile } from "@/generators/release/gen_release_dockerfile";
import { gen_release_terraform } from "@/generators/release/gen_release_terraform";
import { gen_release_tfvars } from "@/generators/release/gen_release_tfvars";
import type { Cloud } from "@/generators/release/terraform/tf_common";

const PLATFORMS = ["android", "ios"] as const;
type Platform = (typeof PLATFORMS)[number];
type ReleaseOpts = { names?: string[]; cloud?: Cloud; platform?: Platform };

/**
 * The named components, in declaration order. With none named: every component but the mobile
 * apps, which are only released on their own.
 */
const pick = (components: Component[], names: string[] = []) =>
  names.length
    ? components.filter(({ name }) => names.includes(name))
    : components.filter(({ kind }) => kind !== "mobile");

/** A mobile app is compiled alone, for one platform, and is never deployed to a cloud */
const mobileError = (components: Component[], cloud?: Cloud) => {
  const mobile = components.filter(({ kind }) => kind === "mobile");
  if (!mobile.length) return "";
  if (components.length > 1)
    return `${mobile.map(({ name }) => name).join(", ")}: a mobile app is released on its own (immutable -release <env> ${mobile[0].name} [android|ios]), never with other components.`;
  return cloud
    ? `${mobile[0].name}: a mobile app is compiled to an .apk/.aab, not deployed: leave out -cloud.`
    : "";
};

/** iOS needs macOS and Xcode, so no dockerfile: the steps to run on a Mac */
const iosSteps = (_appData: AppData, { app }: Component) => [
  `iOS builds need macOS and Xcode; there is no dockerfile for them. On a Mac:`,
  `  cd apps/${app}`,
  `  npx expo prebuild --platform ios --clean`,
  `  cd ios && pod install`,
  `  xcodebuild -workspace *.xcworkspace -scheme ${app} -configuration Release -archivePath build/${app}.xcarchive archive`,
  `Sign and upload the archive from Xcode's Organizer, with the team set in ios/ (or app.json's ios.bundleIdentifier).`,
];

type ReleaseData = { env: string; components: Component[] };

const nothingToWrite = (releaseData: ReleaseData) => ({
  releaseData,
  files: [],
  error: "",
  notes: [],
});

const terraformFiles = async (appData: AppData, releaseData: ReleaseData, cloud: Cloud) => [
  ...(await gen_release_terraform(appData, releaseData, cloud)),
  ...(await gen_release_tfvars(appData, releaseData, cloud)),
];

const releaseFiles = async (appData: AppData, releaseData: ReleaseData, cloud?: Cloud) => {
  const dockerfile = await gen_release_dockerfile(appData, releaseData),
    terraform = cloud ? await terraformFiles(appData, releaseData, cloud) : [];
  return [...dockerfile, ...terraform];
};

/** iOS gets the steps to run on a Mac; everything else gets its files */
const releaseFor = async (
  appData: AppData,
  releaseData: ReleaseData,
  { cloud, platform }: { cloud?: Cloud; platform: Platform },
) => {
  const [first] = releaseData.components;
  if (!first) return nothingToWrite(releaseData);
  if (first.kind === "mobile" && platform === "ios")
    return {
      releaseData,
      files: [],
      error: "",
      notes: iosSteps(appData, first),
    };
  return {
    releaseData,
    files: await releaseFiles(appData, releaseData, cloud),
    error: "",
    notes: [],
  };
};

/**
 * immutable -release <env> [components] [android|ios] [-cloud gcp|aws|azure]: docker/build/<env>/<env>__<components>.dockerfile,
 * and for a cloud <env>__<components>__<cloud>/main.tf with its .auto.tfvars. Each is written only when new.
 */
const release = async (
  appData: AppData,
  env: string,
  { names, cloud, platform = "android" }: ReleaseOpts = {},
) => {
  const releaseData = { env, components: pick(get_components(appData), names) },
    error = mobileError(releaseData.components, cloud);
  if (error) return { releaseData, files: [], error, notes: [] };
  return releaseFor(appData, releaseData, { cloud, platform });
};

export { release, PLATFORMS };
export type { ReleaseOpts, Platform };
