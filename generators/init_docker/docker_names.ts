import { join } from "@/utils/path";
import { AppData } from "@/readers/get_app_data";
import { DB_ASPECTS, type DbAspect } from "@/utils/db_names";
import type { Component } from "@/readers/get_components";

// Every image is Alpine (Elixir, Node, Postgres, TimescaleDB, Mailpit) but the mobile one: Android
// builds need the JDK and the Android SDK, on reactnativecommunity's Ubuntu image
const IMAGES = {
  elixir: "elixir:1.20-alpine",
  alpine: "alpine:3.22", // the release runtime: keep it on the Alpine the Elixir image is built on
  node: "node:22-alpine",
  postgres: "postgres:17-alpine",
  timescale: "timescale/timescaledb:latest-pg17",
  pgvector: "0.8.0",
  android: "reactnativecommunity/react-native-android:v22.0",
};

// Every container listens on 4000; compose maps each to its own host port
const CONTAINER_PORT = 4000;
const SYNTAX = "# syntax=docker/dockerfile:1";

const dockerDir = ({ UmbrellaDir }: AppData) => join(UmbrellaDir, "docker");
const sharedDir = (appData: AppData) => join(dockerDir(appData), "shared");
const componentsDir = (appData: AppData) => join(dockerDir(appData), "components");
const buildDir = (appData: AppData) => join(dockerDir(appData), "build");

// The shared Postgres stage a set of aspects needs: pg, pg_vector, pg_time_series_vector
const pgStage = (aspects: DbAspect[]) =>
  ["pg", ...DB_ASPECTS.filter((a) => aspects.includes(a))].join("_");

// The shared stages a component builds FROM, named so they resolve the same way in compose
// (additional_contexts) and in a release dockerfile (stages of the same name earlier in the file)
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

// my_app_web.dockerfile, my_app_auth_db.dockerfile
const componentFile = ({ app }: Component) => `${app}.dockerfile`;

// Settings a database reads at boot (ImmReleaseManager.Db): AUTH for auth_db, MY_APP for the main db
const dbEnvPrefix = ({ AppNameSnake }: AppData, { name }: Component) =>
  (name === "db" ? AppNameSnake : name.replace(/_db$/, "")).toUpperCase();

// web reads PORT; an API reads <NAME>_PORT (or PORT<n> for a numbered one)
const portEnvs = ({ name }: Component) => [
  "PORT",
  `${name.toUpperCase()}_PORT`,
  ...(name.match(/\d+$/) ? [`PORT${name.match(/\d+$/)![0]}`] : []),
];

const runnable = (components: Component[]) =>
  components.filter(({ kind }) => kind !== "db" && kind !== "mobile");
// Everything compose runs: a mobile app is compiled to an .apk/.aab, never run as a service
const servable = (components: Component[]) => components.filter(({ kind }) => kind !== "mobile");
const mobiles = (components: Component[]) => components.filter(({ kind }) => kind === "mobile");
const databases = (components: Component[]) => components.filter(({ kind }) => kind === "db");

export {
  IMAGES,
  CONTAINER_PORT,
  SYNTAX,
  dockerDir,
  sharedDir,
  componentsDir,
  buildDir,
  pgStage,
  baseStages,
  componentFile,
  dbEnvPrefix,
  portEnvs,
  runnable,
  servable,
  mobiles,
  databases,
};
