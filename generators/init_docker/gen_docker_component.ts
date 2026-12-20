/**
 * Writes a component's dockerfile in docker/components, built from the shared stages in docker/shared. Written once, never overwritten.
 *
 * @module generators/init_docker/gen_docker_component
 * @example
 * ```ts
 * import { gen_docker_component } from "@/generators/init_docker/gen_docker_component";
 * await gen_docker_component(appData, component);
 * ```
 */
import { generateFileOnce } from "@/generators/index";
import { AppData } from "@/readers/get_app_data";
import { toCAPS } from "@/utils/string";
import type { Component } from "@/readers/get_components";
import { SYNTAX, buildEnvRun, componentFile, pgStage } from "./docker_names";

const header = ({ name, app }: Component, from: string) => `${SYNTAX}
# ${name}: ${app} on its own, for every env. Builds FROM the shared stages in docker/shared
# (${from}); compose supplies them as build contexts, a release dockerfile inlines them.`;

/**
 * mix release.component adds the declared databases the component depends on (their repos start
 * with it) and puts the release in /release, so the runtime stage needs no MIX_ENV
 */
const releaseStage = ({ name }: Component) => `FROM elixir_build AS ${name}_release
${buildEnvRun(`mix release.component ${name} /release`)}`;

const elixirComponent = (
  component: Component,
) => `${header(component, "elixir_build, elixir_runtime")}

${releaseStage(component)}

FROM elixir_runtime AS ${component.name}
COPY --chown=app:app --from=${component.name}_release /release ./
CMD ["bin/${component.name}", "start"]
`;

const uiComponent = (component: Component) => `${header(component, "elixir_build, node_runtime")}

${releaseStage(component)}

FROM node_runtime AS ${component.name}
COPY --chown=node:node --from=${component.name}_release /release ./
CMD ["sh", "bin/${component.name}"]
`;

const dbComponent = (component: Component) => `${header(component, pgStage(component.aspects))}

FROM ${pgStage(component.aspects)} AS ${component.name}
ENV POSTGRES_DB=${component.app}
`;

/**
 * Android signing keys: config/<env>/external_service_keys/mobile.exs names them, Infisical holds them
 */
const signingEnv = ({ name }: Component, key: string) => `${toCAPS(name)}_ANDROID_${key}`;
const SIGNING_SECRETS: [string, string][] = [
  ["keystore", "KEYSTORE_BASE64"],
  ["keystore_password", "KEYSTORE_PASSWORD"],
  ["key_alias", "KEY_ALIAS"],
  ["key_password", "KEY_PASSWORD"],
];
/** One to a line, in the build command comment and in the RUN */
const secretFlags = (component: Component) =>
  SIGNING_SECRETS.map(([id, key]) => `--secret id=${id},env=${signingEnv(component, key)}`).join(
    " \\\n#     ",
  );

const secretMounts = SIGNING_SECRETS.map(([id]) => `    --mount=type=secret,id=${id}`).join(
  " \\\n",
);

const mobileComponent = (component: Component) => `${SYNTAX}
# ${component.name}: ${component.app}, compiled for Android. Builds FROM the shared stages in docker/shared
# (mobile_deps); a release dockerfile inlines them. Not a service: the last stage holds only the
# .apk and .aab, so build it with --output, never in compose.
#   infisical run --env=prod -- docker build -f docker/build/prod/prod__${component.name}.dockerfile --target ${component.name} \\
#     ${secretFlags(component)} \\
#     --output type=local,dest=docker/build/prod/${component.name} .
# Without the secrets the build is signed with the debug key: fine for testing, not for the stores.

FROM mobile_deps AS ${component.name}_source
# The whole workspace: the app and the shared lib/typescript code it imports
COPY apps apps
WORKDIR /app/apps/${component.app}
RUN npx expo prebuild --platform android --no-install --clean

FROM ${component.name}_source AS ${component.name}_android
RUN --mount=type=cache,target=/root/.gradle \\
${secretMounts} \\
    set -e; SIGNING=""; \\
    if [ -s /run/secrets/keystore ]; then \\
      base64 -d /run/secrets/keystore > /tmp/release.keystore; \\
      SIGNING="-Pandroid.injected.signing.store.file=/tmp/release.keystore \\
        -Pandroid.injected.signing.store.password=$(cat /run/secrets/keystore_password) \\
        -Pandroid.injected.signing.key.alias=$(cat /run/secrets/key_alias) \\
        -Pandroid.injected.signing.key.password=$(cat /run/secrets/key_password)"; \\
    fi; \\
    cd android && ./gradlew --no-daemon assembleRelease bundleRelease $SIGNING && \\
    mkdir /out && cp app/build/outputs/apk/release/*.apk app/build/outputs/bundle/release/*.aab /out/ && \\
    rm -f /tmp/release.keystore

FROM scratch AS ${component.name}
COPY --from=${component.name}_android /out /
`;

const componentDockerfile = (component: Component) => {
  switch (component.kind) {
    case "db":
      return dbComponent(component);
    case "ui":
      return uiComponent(component);
    case "mobile":
      return mobileComponent(component);
    default:
      return elixirComponent(component);
  }
};

/** Written once: later runs keep what the user changed */
const gen_docker_component = (appData: AppData, component: Component) =>
  generateFileOnce(
    {
      dir: appData.ComponentsDir,
      filename: componentFile(component),
      content: componentDockerfile(component),
    },
    "gen_docker_component",
  );

export { gen_docker_component, componentDockerfile, signingEnv, SIGNING_SECRETS };
