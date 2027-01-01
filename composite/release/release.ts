/**
 * Writes the release files for an environment and the named components, in declaration order.
 * When no component matches, nothing is written.
 *
 * With no names given, every component but the mobile apps is released. A mobile app is compiled
 * alone, for one platform, and never deployed to a cloud. iOS needs macOS and Xcode, so it gets the
 * steps to run on a Mac instead of a dockerfile.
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
import { gen_release_dockerfile, type Release } from "@/generators/release/gen_release_dockerfile";
import { gen_release_terraform } from "@/generators/release/gen_release_terraform";
import { gen_release_tfvars } from "@/generators/release/gen_release_tfvars";
import { endpointsOf, type Cloud } from "@/generators/release/terraform/tf_common";

const PLATFORMS = ["android", "ios"] as const;
type Platform = (typeof PLATFORMS)[number];
type ReleaseOpts = {
  names?: string[];
  cloud?: Cloud;
  platform?: Platform;
  /** lets anyone call its APIs once deployed */
  isPublic?: boolean;
  /** replaces the main.tf that is there */
  force?: boolean;
};

const namedOrAllButMobile = (components: Component[], names: string[] = []) =>
  names.length
    ? components.filter(({ name }) => names.includes(name))
    : components.filter(({ kind }) => kind !== "mobile");

const mobileReleaseError = (components: Component[], cloud?: Cloud) => {
  const mobile = components.filter(({ kind }) => kind === "mobile");
  if (!mobile.length) return "";
  if (components.length > 1)
    return `${mobile.map(({ name }) => name).join(", ")}: a mobile app is released on its own (immutable -release <env> ${mobile[0].name} [android|ios]), never with other components.`;
  return cloud
    ? `${mobile[0].name}: a mobile app is compiled to an .apk/.aab, not deployed: leave out -cloud.`
    : "";
};

const publicReleaseError = (appData: AppData, { components, isPublic }: Release) =>
  isPublic && components.length && !endpointsOf(appData, { components }).length
    ? "-public opens APIs and UIs, and this release has none."
    : "";

const iosStepsOnMac = (_appData: AppData, { app }: Component) => [
  `iOS builds need macOS and Xcode; there is no dockerfile for them. On a Mac:`,
  `  cd apps/${app}`,
  `  npx expo prebuild --platform ios --clean`,
  `  cd ios && pod install`,
  `  xcodebuild -workspace *.xcworkspace -scheme ${app} -configuration Release -archivePath build/${app}.xcarchive archive`,
  `Sign and upload the archive from Xcode's Organizer, with the team set in ios/ (or app.json's ios.bundleIdentifier).`,
];

const nothingToWrite = (releaseData: Release) => ({
  releaseData,
  files: [],
  error: "",
  notes: [],
});

const terraformFiles = async (
  appData: AppData,
  releaseData: Release,
  cloud: Cloud,
  { force }: ReleaseOpts,
) => [
  ...(await gen_release_terraform(appData, releaseData, cloud, { force })),
  ...(await gen_release_tfvars(appData, releaseData, cloud)),
];

const releaseFiles = async (
  appData: AppData,
  releaseData: Release,
  { cloud, force }: ReleaseOpts,
) => {
  const dockerfile = await gen_release_dockerfile(appData, releaseData),
    terraform = cloud ? await terraformFiles(appData, releaseData, cloud, { force }) : [];
  return [...dockerfile, ...terraform];
};

const releaseFor = async (
  appData: AppData,
  releaseData: Release,
  { cloud, platform, force }: ReleaseOpts,
) => {
  const [first] = releaseData.components;
  if (!first) return nothingToWrite(releaseData);
  if (first.kind === "mobile" && platform === "ios")
    return {
      releaseData,
      files: [],
      error: "",
      notes: iosStepsOnMac(appData, first),
    };
  return {
    releaseData,
    files: await releaseFiles(appData, releaseData, { cloud, force }),
    error: "",
    notes: [],
  };
};

/**
 * immutable -release <env> [components] [android|ios] [-cloud gcp|aws|azure [-public] [-force]]: docker/build/<env>/<env>__<components>.dockerfile,
 * and for a cloud <env>__<components>__<cloud>/main.tf with its .auto.tfvars. Each is written only when new;
 * force replaces main.tf, never the .auto.tfvars, which holds the developer's values.
 */
const release = async (
  appData: AppData,
  env: string,
  { names, cloud, platform = "android", isPublic, force }: ReleaseOpts = {},
) => {
  const components = namedOrAllButMobile(get_components(appData), names),
    releaseData: Release = { env, components, isPublic },
    error = mobileReleaseError(components, cloud) || publicReleaseError(appData, releaseData);
  if (error) return { releaseData, files: [], error, notes: [] };
  return releaseFor(appData, releaseData, { cloud, platform, force });
};

export { release, PLATFORMS };
export type { ReleaseOpts, Platform };
