import crypto from "crypto";
import { AppData } from "@/readers/get_app_data";
import { generateFileOnce } from "@/generators/index";
import { dockerDir } from "./docker_names";

// Compose settings for both compose files. Written once: values set here are kept.
const dockerEnv = ({ AppNameSnake }: AppData) => `COMPOSE_PROJECT_NAME=${AppNameSnake}
# dev starts Mailpit; set COMPOSE_PROFILES= (empty) to run as production, without it
COMPOSE_PROFILES=dev
MIX_ENV=prod
PHX_HOST=localhost
# Local only: production sets its own
SECRET_KEY_BASE=${crypto.randomBytes(48).toString("hex")}
`;

const gen_docker_env = (appData: AppData) =>
  generateFileOnce(
    { dir: dockerDir(appData), filename: ".env", content: dockerEnv(appData) },
    "gen_docker_env",
  );

export { gen_docker_env };
