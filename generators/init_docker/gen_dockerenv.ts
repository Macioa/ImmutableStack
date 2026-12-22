/**
 * Writes the docker .env with compose settings for both compose files. Written once, so values set there are kept.
 *
 * @module generators/init_docker/gen_dockerenv
 * @example
 * ```ts
 * import { gen_docker_env } from "@/generators/init_docker/gen_dockerenv";
 * await gen_docker_env(appData);
 * ```
 */
import crypto from "crypto";
import { AUTH_PROD_SECRETS } from "@/generators/add_auth/prod_secrets";
import { AppData } from "@/readers/get_app_data";
import { generateFileOnce } from "@/generators/index";

const AUTH_PROD_KEYS = AUTH_PROD_SECRETS.map(({ key }) => key).join(" and ");

const dockerEnv = ({ AppNameSnake }: AppData) => `COMPOSE_PROJECT_NAME=${AppNameSnake}
# dev starts Mailpit; set COMPOSE_PROFILES= (empty) to run as production, without it
COMPOSE_PROFILES=dev
MIX_ENV=docker
PHX_HOST=localhost
# Also the build_env build secret: every value here is compiled into the app at build, never
# passed to a running container. Add INFISICAL_CLIENT_ID / INFISICAL_CLIENT_SECRET /
# INFISICAL_PROJECT_ID (and INFISICAL_API_URL for a self-hosted or local Infisical, default
# https://app.infisical.com) to pull from Infisical, or <GROUP>_<KEY> (e.g. EMAIL_API_KEY) directly.
# A prod build pulls its keys from the Infisical project's prod environment: README.md, Prod secrets.
# Prod needs ${AUTH_PROD_KEYS} once auth is added, and won't start without them.
# Local only: production builds with its own
SECRET_KEY_BASE=${crypto.randomBytes(48).toString("hex")}
`;

const gen_docker_env = (appData: AppData) =>
  generateFileOnce(
    { dir: appData.DockerDir, filename: ".env", content: dockerEnv(appData) },
    "gen_docker_env",
  );

export { gen_docker_env };
