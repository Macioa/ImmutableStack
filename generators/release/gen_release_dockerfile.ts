/**
 * Writes the release dockerfile for an env and its components once, named env__components.dockerfile.
 *
 * Each set of components gets its own file (prod__web-auth-auth_db). It is self-contained: the
 * shared stages once, taken from the project's own copy when there is one, then a target per
 * component. Mailpit is dev only, so it is never included.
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

/** isPublic: anyone may call its APIs once deployed (-public) */
type Release = { env: string; components: Component[]; isPublic?: boolean };

const releaseName = ({ env, components }: Release) =>
  `${env}__${components.map(({ name }) => name).join("-")}`;
const releaseDir = (appData: AppData, { env }: Release) => join(appData.BuildDir, env);
/** prod__web-auth-auth_db__gcp: named by cloud, so clouds never share Terraform state */
const terraformName = (release: Release, cloud: string) => `${releaseName(release)}__${cloud}`;
const terraformDir = (appData: AppData, release: Release, cloud: string) =>
  join(releaseDir(appData, release), terraformName(release, cloud));

const projectCopyOr = (file: string, fallback: () => string) =>
  existsSync(file) ? readFileSync(file, "utf8") : fallback();
const withoutSyntax = (dockerfile: string) => dockerfile.replace(`${SYNTAX}\n`, "").trim();

const sharedFilesBuiltFrom = (components: Component[]) => {
  const stages = components.flatMap(baseStages),
    needs: Record<string, boolean> = {
      "elixir.dockerfile": stages.some((s) => s.startsWith("elixir")),
      "node.dockerfile": stages.includes("node_runtime"),
      "postgres.dockerfile": stages.some((s) => s.startsWith("pg")),
      "mobile.dockerfile": stages.includes("mobile_deps"),
    };
  return [...SHARED, MOBILE_SHARED].filter(([file]) => needs[file]);
};

/** Each image is built for one env, so a container of it starts under that env's rules */
const withAppEnv = (env: string) => (dockerfile: string) =>
  dockerfile.replace(/^FROM elixir_runtime AS \w+$/m, (stage) => `${stage}\nENV APP_ENV=${env}`);

const runtimeSettings = (env: string) =>
  env === "prod"
    ? `run them with INFISICAL_PROJECT_ID, INFISICAL_ENV,
# INFISICAL_CLIENT_ID and INFISICAL_CLIENT_SECRET, and every setting is read from Infisical as they start.`
    : `settings come from Infisical (INFISICAL_* env vars) and env
# vars as they start, env vars winning.`;

const selfContainedDockerfile = (appData: AppData, release: Release) => {
  const shared = sharedFilesBuiltFrom(release.components).map(([file, template]) =>
      projectCopyOr(join(appData.SharedDir, file), template),
    ),
    parts = release.components.map((c) =>
      projectCopyOr(join(appData.ComponentsDir, componentFile(c)), () => componentDockerfile(c)),
    ),
    targets = release.components.map(({ name }) => name).join(", ");
  return `${SYNTAX}
# Release ${releaseName(release)} for ${release.env}: written once, never overwritten.
# Targets: ${targets}
#   docker build -f docker/build/${release.env}/${releaseName(release)}.dockerfile --target <component> .
# The images hold no secret: ${runtimeSettings(release.env)}

${[...shared, ...parts].map(withoutSyntax).map(withAppEnv(release.env)).join("\n\n")}
`;
};

const gen_release_dockerfile = (appData: AppData, release: Release) =>
  generateFileOnce(
    {
      dir: releaseDir(appData, release),
      filename: `${releaseName(release)}.dockerfile`,
      content: selfContainedDockerfile(appData, release),
    },
    "gen_release_dockerfile",
  );

export { gen_release_dockerfile, releaseName, releaseDir, terraformName, terraformDir };
export type { Release };
