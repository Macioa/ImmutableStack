/**
 * Docker names and helpers shared by the docker generators: base images, the container port, dockerfile paths, database stages and env prefixes, and component filters.
 *
 * Every image is Alpine but the mobile one: Android builds need the JDK and the Android SDK, on
 * reactnativecommunity's Ubuntu image. `alpine` is the release runtime, so keep it on the Alpine
 * the Elixir image is built on.
 *
 * Compose maps each container to its own host port. An Elixir endpoint listens on the port in
 * runtime.exs, since prod ignores env vars; a UI's Node server gets PORT=4000. A database's setting
 * prefix is AUTH for auth_db and MY_APP for the main db, read at boot by ImmReleaseManager.Db.
 *
 * Stage names are the same in compose (additional_contexts) and in a release dockerfile (earlier
 * stages of the file), so a component builds from them either way. Mobile apps are compiled to an
 * .apk or .aab, so compose never runs them.
 *
 * @module generators/init_docker/docker_names
 * @example
 * ```ts
 * import { componentFile } from "@/generators/init_docker/docker_names";
 * const file = componentFile(component);
 * ```
 */
import { AppData } from "@/readers/get_app_data";
import { DB_ASPECTS, type DbAspect } from "@/utils/db_names";
import { toCAPS } from "@/utils/string";
import type { Component } from "@/readers/get_components";

const IMAGES = {
  elixir: "elixir:1.20-alpine",
  alpine: "alpine:3.22",
  node: "node:22-alpine",
  postgres: "postgres:17-alpine",
  timescale: "timescale/timescaledb:latest-pg17",
  pgvector: "0.8.0",
  nginx: "nginx:1.28-alpine",
  android: "reactnativecommunity/react-native-android:v22.0",
};

const CONTAINER_PORT = 4000;
/** Public authorities plus those of RDS, which no public list holds: in every Elixir image */
const AWS_DB_CA_FILE = "/etc/ssl/aws-databases.pem";
const RDS_AUTHORITIES = "https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem";
const SYNTAX = "# syntax=docker/dockerfile:1";

const pgStage = (aspects: DbAspect[]) =>
  ["pg", ...DB_ASPECTS.filter((a) => aspects.includes(a))].join("_");

const baseStages = ({ kind, aspects }: Component): string[] => {
  switch (kind) {
    case "db":
      return [pgStage(aspects)];
    case "ui":
      return ["elixir_build", "node_runtime"];
    case "mobile":
      return ["mobile_deps"];
    default:
      return ["elixir_build", "elixir_runtime"];
  }
};

const componentFile = ({ app }: Component) => `${app}.dockerfile`;

const dbEnvPrefix = ({ AppNameCaps }: AppData, { name }: Component) =>
  name === "db" ? AppNameCaps : toCAPS(name.replace(/_db$/, ""));

/** An Elixir endpoint keeps its own port, which prod can't change by env var; the rest get PORT */
const containerPort = ({ port }: Component) => port || CONTAINER_PORT;

const runnable = (components: Component[]) =>
  components.filter(({ kind }) => kind !== "db" && kind !== "mobile");
const servable = (components: Component[]) => components.filter(({ kind }) => kind !== "mobile");
const mobiles = (components: Component[]) => components.filter(({ kind }) => kind === "mobile");
const databases = (components: Component[]) => components.filter(({ kind }) => kind === "db");

export {
  IMAGES,
  CONTAINER_PORT,
  AWS_DB_CA_FILE,
  RDS_AUTHORITIES,
  SYNTAX,
  pgStage,
  baseStages,
  componentFile,
  dbEnvPrefix,
  containerPort,
  runnable,
  servable,
  mobiles,
  databases,
};
