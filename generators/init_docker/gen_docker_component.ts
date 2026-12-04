import { generateFileOnce } from "@/generators/index";
import { AppData } from "@/readers/get_app_data";
import type { Component } from "@/readers/get_components";
import { SYNTAX, componentsDir, componentFile, pgStage } from "./docker_names";

const header = ({ name, app }: Component, from: string) => `${SYNTAX}
# ${name}: ${app} on its own, for every env. Builds FROM the shared stages in docker/shared
# (${from}); compose supplies them as build contexts, a release dockerfile inlines them.`;

// The release is moved to /release so the runtime stage needs no MIX_ENV
const releaseStage = ({ name }: Component) => `FROM elixir_build AS ${name}_release
RUN mix release ${name} && mv _build/*-${name}/rel/${name} /release`;

const elixirComponent = (component: Component) => `${header(component, "elixir_build, elixir_runtime")}

${releaseStage(component)}

FROM elixir_runtime AS ${component.name}
COPY --from=${component.name}_release /release ./
CMD ["bin/${component.name}", "start"]
`;

const uiComponent = (component: Component) => `${header(component, "elixir_build, node_runtime")}

${releaseStage(component)}

FROM node_runtime AS ${component.name}
COPY --from=${component.name}_release /release ./
CMD ["sh", "bin/${component.name}"]
`;

const dbComponent = (component: Component) => `${header(component, pgStage(component.aspects))}

FROM ${pgStage(component.aspects)} AS ${component.name}
ENV POSTGRES_DB=${component.app}
`;

const componentDockerfile = (component: Component) => {
  switch (component.kind) {
    case "db":
      return dbComponent(component);
    case "ui":
      return uiComponent(component);
    default:
      return elixirComponent(component);
  }
};

// Written once: later runs keep what the user changed
const gen_docker_component = (appData: AppData, component: Component) =>
  generateFileOnce(
    { dir: componentsDir(appData), filename: componentFile(component), content: componentDockerfile(component) },
    "gen_docker_component"
  );

export { gen_docker_component, componentDockerfile };
