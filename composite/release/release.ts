import { AppData } from "@/readers/get_app_data";
import { get_components, type Component } from "@/readers/get_components";
import { gen_release_dockerfile } from "@/generators/release/gen_release_dockerfile";
import { gen_release_terraform } from "@/generators/release/gen_release_terraform";
import type { Cloud } from "@/generators/release/terraform/tf_common";

type ReleaseOpts = { names?: string[]; cloud?: Cloud };

// The named components (all of them when none are named), in declaration order
const pick = (components: Component[], names: string[] = []) =>
  names.length ? components.filter(({ name }) => names.includes(name)) : components;

// immutable -release <env> [components] [-cloud gcp|aws|azure]: docker/build/<env>/<env>__<components>.dockerfile,
// and the .tf of the same name for a cloud. Both are written only when new.
const release = async (appData: AppData, env: string, { names, cloud }: ReleaseOpts = {}) => {
  const releaseData = { env, components: pick(get_components(appData), names) };
  const dockerfile = await gen_release_dockerfile(appData, releaseData);
  const terraform = cloud ? await gen_release_terraform(appData, releaseData, cloud) : [];
  return { releaseData, files: [...dockerfile, ...terraform] };
};

export { release };
export type { ReleaseOpts };
