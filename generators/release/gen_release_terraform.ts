/**
 * Writes the Terraform file for a release on the chosen cloud (gcp, aws or azure) once.
 *
 * @module generators/release/gen_release_terraform
 * @example
 * ```ts
 * import { gen_release_terraform } from "@/generators/release/gen_release_terraform";
 * gen_release_terraform(appData, { env: "prod", components }, "gcp");
 * ```
 */
import { generateFileOnce } from "@/generators/index";
import { AppData } from "@/readers/get_app_data";
import { releaseName, releaseDir, type Release } from "./gen_release_dockerfile";
import { tf_gcp } from "./terraform/tf_gcp";
import { tf_aws } from "./terraform/tf_aws";
import { tf_azure } from "./terraform/tf_azure";
import type { Cloud } from "./terraform/tf_common";

const PROVIDERS: Record<Cloud, (appData: AppData, release: Release, name: string) => string> = {
  gcp: tf_gcp,
  aws: tf_aws,
  azure: tf_azure,
};

// Next to the release dockerfile, with its name: prod__web-auth.dockerfile, prod__web-auth.tf
const gen_release_terraform = (appData: AppData, release: Release, cloud: Cloud) => {
  const name = releaseName(release);
  return generateFileOnce(
    {
      dir: releaseDir(appData, release),
      filename: `${name}.tf`,
      content: PROVIDERS[cloud](appData, release, name),
    },
    "gen_release_terraform",
  );
};

export { gen_release_terraform };
