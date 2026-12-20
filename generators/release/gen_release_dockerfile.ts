/**
 * Writes the release dockerfile for an env and its components once, named env__components.dockerfile.
 *
 * @module generators/release/gen_release_dockerfile
 * @example
 * ```ts
 * import { gen_release_dockerfile } from "@/generators/release/gen_release_dockerfile";
 * gen_release_dockerfile(appData, { env: "prod", components });
 * ```
 */
import { existsSync, readFileSync } from "fs";
import { generateFileOnce } from "@/generators/index";
import { AppData } from "@/readers/get_app_data";
import { join } from "@/utils/path";
import type { Component } from "@/readers/get_components";
import { SHARED, MOBILE_SHARED } from "@/generators/init_docker/gen_docker_shared";
import { componentDockerfile } from "@/generators/init_docker/gen_docker_component";
import { SYNTAX, componentFile, baseStages } from "@/generators/init_docker/docker_names";

type Release = { env: string; components: Component[] };

/**
 * prod__web-auth-auth_db: the env and its components, so each set of components is its own file
 */
const releaseName = ({ env, components }: Release) =>
  `${env}__${components.map(({ name }) => name).join("-")}`;
const releaseDir = (appData: AppData, { env }: Release) => join(appData.BuildDir, env);
/** prod__web-auth-auth_db__gcp: named by cloud, so clouds never share Terraform state */
const terraformName = (release: Release, cloud: string) => `${releaseName(release)}__${cloud}`;
const terraformDir = (appData: AppData, release: Release, cloud: string) =>
  join(releaseDir(appData, release), terraformName(release, cloud));

/** The project's own copy when there is one, so changes made to it are released */
const readOr = (file: string, fallback: () => string) =>
  existsSync(file) ? readFileSync(file, "utf8") : fallback();
const withoutSyntax = (dockerfile: string) => dockerfile.replace(`${SYNTAX}\n`, "").trim();

/**
 * Shared files whose stages these components build FROM (Mailpit is dev only, never released)
 */
const sharedFiles = (components: Component[]) => {
  const stages = components.flatMap(baseStages),
    needs: Record<string, boolean> = {
      "elixir.dockerfile": stages.some((s) => s.startsWith("elixir")),
      "node.dockerfile": stages.includes("node_runtime"),
      "postgres.dockerfile": stages.some((s) => s.startsWith("pg")),
      "mobile.dockerfile": stages.includes("mobile_deps"),
    };
  return [...SHARED, MOBILE_SHARED].filter(([file]) => needs[file]);
};

/**
 * One self-contained file: the shared stages once, then a target per component built FROM them
 */
const releaseDockerfile = (appData: AppData, release: Release) => {
  const shared = sharedFiles(release.components).map(([file, template]) =>
      readOr(join(appData.SharedDir, file), template),
    ),
    parts = release.components.map((c) =>
      readOr(join(appData.ComponentsDir, componentFile(c)), () => componentDockerfile(c)),
    ),
    targets = release.components.map(({ name }) => name).join(", ");
  return `${SYNTAX}
# Release ${releaseName(release)} for ${release.env}: written once, never overwritten.
# Targets: ${targets}
#   docker build -f docker/build/${release.env}/${releaseName(release)}.dockerfile --target <component> \\
#     --secret id=build_env,src=<dotenv file> .
# The build_env secret (INFISICAL_CLIENT_ID/_SECRET/_PROJECT_ID, SECRET_KEY_BASE, <GROUP>_<KEY>) is
# compiled into the app: the image runs with no secret env vars or config files.

${[...shared, ...parts].map(withoutSyntax).join("\n\n")}
`;
};

const gen_release_dockerfile = (appData: AppData, release: Release) =>
  generateFileOnce(
    {
      dir: releaseDir(appData, release),
      filename: `${releaseName(release)}.dockerfile`,
      content: releaseDockerfile(appData, release),
    },
    "gen_release_dockerfile",
  );

export { gen_release_dockerfile, releaseName, releaseDir, terraformName, terraformDir };
export type { Release };
