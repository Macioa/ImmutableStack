/**
 * Adds the docker compose scripts to the umbrella package.json.
 *
 * @module injectors/init_docker/inject_docker_scripts_package
 * @example
 * ```ts
 * import { inject_docker_scripts_package } from "@/injectors/init_docker/inject_docker_scripts_package";
 * inject_docker_scripts_package(appData);
 * ```
 */
import { join } from "../../utils/path";
import { inject_file, Injection, InjectType } from "../../injectors/index";
import { AppData } from "../../readers/get_app_data";
import { logScript } from "../../utils/os_adapter";

type DockerScript = [name: string, message: string, command?: string];

const COMPOSE = "docker compose -f docker/compose.yaml";
const CLUSTER = "docker compose -f docker/compose.cluster.yaml";
const ISOLATED = "docker compose -f docker/compose.isolated.yaml";
const dockerMessage = (action: string) => `${action} (** Docker **) ...`;

const dockerScripts = (app: string): DockerScript[] => [
  ["APP MAINTENANCE DOCKERIZED", "APP MAINTENANCE"],
  ["d.deps", dockerMessage("Fetching Dependencies"), `${COMPOSE} run --rm ${app}_dev mix deps.get`],
  ["d.comp", dockerMessage("Compiling Apps"), `${COMPOSE} run --rm ${app}_dev mix compile`],
  [
    "d.mig",
    dockerMessage("Running Database Migrations"),
    `${COMPOSE} run --rm ${app}_dev mix ecto.migrate`,
  ],
  ["APP STARTUP DOCKERIZED", "APP STARTUP"],
  [
    "d.test",
    dockerMessage("Running Tests"),
    `${COMPOSE} run --rm -e MIX_ENV=test -e DB_HOST=${app}_db ${app}_dev bash -c \\\"mix deps.get && mix test\\\"`,
  ],
  ["d.serv", dockerMessage("Starting Server"), `${COMPOSE} up -d`],
  ["SERVICE LOGS", "SERVICE LOGS"],
  ["d.logs", dockerMessage("Fetching Logs"), `${COMPOSE} logs --follow`],
  ["COMPOSE UTILITIES", "COMPOSE UTILITIES"],
  ["d.build", dockerMessage("Building Apps"), `${COMPOSE} build`],
  ["d.restart", dockerMessage("Restarting Apps"), `${COMPOSE} restart -d`],
  ["BUILD, RUN, STOP, DESTROY CONTAINERS", "BUILD, RUN, STOP, DESTROY CONTAINERS"],
  [
    "d.up",
    dockerMessage("Starting Apps"),
    "yarn d.kill && yarn d.deps && yarn d.comp && yarn d.serv && yarn d.logs",
  ],
  ["d.down", dockerMessage("Stopping Apps"), `${COMPOSE} down`],
  ["d.db", dockerMessage("Starting Only the Database"), `${COMPOSE} up -d ${app}_db`],
  ["HOLD OR KILL CONTAINERS", "HOLD OR KILL CONTAINERS"],
  ["d.hold", dockerMessage("Holding Containers"), `${COMPOSE} run --rm ${app}_dev sh`],
  ["d.kill", dockerMessage("Killing Apps"), `${COMPOSE} kill`],
  ["CLUSTER", "CLUSTER"],
  ["c.up", dockerMessage("Starting 3 Clustered Nodes"), `${CLUSTER} up -d --build`],
  ["c.down", dockerMessage("Stopping Clustered Nodes"), `${CLUSTER} down`],
  ["ISOLATED", "ISOLATED"],
  ["i.up", dockerMessage("Starting Every Component Alone"), `${ISOLATED} up -d --build`],
  ["i.down", dockerMessage("Stopping Isolated Components"), `${ISOLATED} down`],
];

const scriptEntry = ([name, message, command]: DockerScript) =>
  `"${name}": "${[logScript(message), command].filter(Boolean).join(" && ")}",`;

const dockerScriptsContent = (app: string) =>
  `\n${dockerScripts(app).map(scriptEntry).join("\n    ")}\n`;

const inject_docker_scripts_package = ({ UmbrellaDir, AppNameSnake }: AppData) => {
  const file = join(UmbrellaDir || "", "package.json"),
    injections: Injection[] = [
      [InjectType.AFTER, /"scripts"\s*:\s\{/g, dockerScriptsContent(AppNameSnake)],
    ];
  return inject_file({ file, injections }, "inject_docker_scripts_package");
};

export { inject_docker_scripts_package };
