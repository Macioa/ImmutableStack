/**
 * Writes the Terraform file for a release on the chosen cloud (gcp, aws or azure), as main.tf in the
 * release's own folder: docker/build/<env>/<env>__<components>__<cloud>/main.tf. It is written once,
 * unless force replaces the one that is there.
 *
 * @module generators/release/gen_release_terraform
 * @example
 * ```ts
 * import { gen_release_terraform } from "@/generators/release/gen_release_terraform";
 * await gen_release_terraform(appData, { env: "prod", components }, "gcp", { force: true });
 * ```
 */
import { generateFile, generateFileOnce } from "@/generators/index";
import { AppData } from "@/readers/get_app_data";
import { releaseName, terraformDir, type Release } from "./gen_release_dockerfile";
import { tf_gcp } from "./terraform/tf_gcp";
import { tf_aws } from "./terraform/tf_aws";
import { tf_azure } from "./terraform/tf_azure";
import type { Cloud } from "./terraform/tf_common";

const PROVIDERS: Record<Cloud, (appData: AppData, release: Release, name: string) => string> = {
  gcp: tf_gcp,
  aws: tf_aws,
  azure: tf_azure,
};

const gen_release_terraform = (
  appData: AppData,
  release: Release,
  cloud: Cloud,
  { force = false }: { force?: boolean } = {},
) => {
  const write = force ? generateFile : generateFileOnce;
  return write(
    {
      dir: terraformDir(appData, release, cloud),
      filename: "main.tf",
      content: PROVIDERS[cloud](appData, release, releaseName(release)),
    },
    "gen_release_terraform",
  );
};

export { gen_release_terraform };
