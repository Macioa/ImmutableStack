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
# Every value here is an env var of the containers, read by the app's Settings module as they start.
# No image holds one. This file is in git: put secrets in .env.local beside it, which is not. To load
# Infisical too, set INFISICAL_CLIENT_ID, INFISICAL_CLIENT_SECRET and INFISICAL_PROJECT_ID there (and
# INFISICAL_SITE_URL for a self-hosted one: http://host.docker.internal:<port> when it runs here).
# MIX_ENV=prod also means APP_ENV=prod: then only APP_ENV and INFISICAL_* count, everything else
# comes from Infisical, and the app won't start without it (README.md, Prod secrets). Add
# APP_ENV=staging to run a prod build with these values instead.
# Prod needs ${AUTH_PROD_KEYS} once auth is added.
# Local only: prod has its own, in Infisical
SECRET_KEY_BASE=${crypto.randomBytes(48).toString("hex")}
`;

const gen_docker_env = (appData: AppData) =>
  generateFileOnce(
    { dir: appData.DockerDir, filename: ".env", content: dockerEnv(appData) },
    "gen_docker_env",
  );

export { gen_docker_env };
