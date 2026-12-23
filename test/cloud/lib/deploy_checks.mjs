/**
 * What is checked of one deployment: Terraform, hosting, the database, Infisical and the cloud
 * queue. The same list runs on every cloud and in both envs: staging reads env vars and Infisical,
 * prod reads Infisical alone.
 *
 * @module test/cloud/lib/deploy_checks
 * @example
 * ```js
 * import { deployChecks } from "./deploy_checks.mjs";
 * await runChecks(deployChecks({ cloud, env: "staging", terraform, project }), record);
 * ```
 */
import { randomBytes } from "node:crypto";
import { attempt, waitFor } from "./exec.mjs";
import { askInside, databaseAuthority, findContainer, logsOf, runImage } from "./containers.mjs";
import { IMAGE_TAG, imageName } from "./sample.mjs";

const PASSWORD = "cloud-test-password";

const CONNECT =
  "Application.ensure_all_started(:ssl); " +
  '{:ok, _, _} = Ecto.Migrator.with_repo(Cloud.Repo, &(&1.query!("select 1")))';

const MIGRATE =
  "Application.ensure_all_started(:ssl); " +
  "{:ok, _, _} = Ecto.Migrator.with_repo(Cloud.Repo, &Ecto.Migrator.run(&1, :up, all: true))";

const loginEnv = ({ project, env }) => ({
  APP_ENV: env,
  INFISICAL_PROJECT_ID: project.id,
  INFISICAL_ENV: env,
  INFISICAL_SITE_URL: project.site,
  INFISICAL_CLIENT_ID: project.clientId,
  INFISICAL_CLIENT_SECRET: project.clientSecret,
});

const databaseEnv = (host) => ({
  CLOUD_DATABASE_HOST: host,
  CLOUD_DATABASE_NAME: "cloud_db",
  CLOUD_DATABASE_USER: "postgres",
  CLOUD_DATABASE_PASSWORD: PASSWORD,
  CLOUD_DATABASE_SSL: "true",
});

/** What Terraform passes a container. In prod that is the Infisical login alone */
const containerEnv = async (context) => {
  const { cloud, terraform, env } = context,
    login = loginEnv(context),
    { host } = await cloud.database(terraform);
  return env === "prod" ? login : { ...login, ...databaseEnv(host) };
};

const evaluate = async (context, code, log) => {
  const { cloud, env, terraform } = context,
    settings = await containerEnv(context),
    { host, address } = await cloud.database(terraform);
  return runImage(imageName(cloud.name, "web"), settings, ["bin/web", "eval", code], {
    log: `${log}_${cloud.name}_${env}`,
    hosts: address ? { [host]: address } : {},
  });
};

const variablesFor = ({ project, env, cloud }) => ({
  db_password: PASSWORD,
  image_tag: IMAGE_TAG,
  infisical_project_id: project.id,
  infisical_env: env,
  infisical_host: project.site,
  infisical_client_id: project.clientId,
  infisical_client_secret: project.clientSecret,
  ...cloud.variables,
});

const saveSettings = ({ cloud, project, env }) =>
  project.save(env, {
    SECRET_KEY_BASE: randomBytes(48).toString("base64url"),
    ...cloud.settings,
  });

/** Asks the deployed web container, from its own network */
const askWeb = async (cloud, path, options) =>
  askInside(await findContainer(cloud.web), 4000, path, options);

/** The notes whose title is given, through the deployed API */
const notesTitled = async ({ cloud }, title) => {
  const { body } = await askWeb(cloud, "/api/note");
  return (body.data || []).filter(({ example2 }) => example2 === title);
};

const send = async ({ cloud }, payload) => {
  const { status, body } = await askWeb(cloud, "/api/cloud_test", {
    method: "POST",
    json: payload,
  });
  if (status !== 202) throw new Error(`Sending answered ${status}: ${JSON.stringify(body)}`);
  return body;
};

const quote = (value) => JSON.stringify(value).slice(0, 200);

const applyCheck = (context) => ({
  name: "Terraform applies to an empty account in one go",
  run: async () => {
    await context.terraform.apply();
    return `${(await context.terraform.resources()).length} resources`;
  },
});

const publishCheck = (context) => ({
  name: "Applying again with the images pushed completes the deployment",
  run: async () => {
    const { cloud, terraform } = context;
    await terraform.apply(cloud.firstTargets);
    await cloud.publishImages(terraform);
    await terraform.apply();
    return "complete";
  },
});

/** Past a failed apply, by removing by hand what blocks the next one */
const deployedCheck = (context) => ({
  name: "Every service starts, with what failed above put right by hand",
  run: async () => {
    const { cloud, terraform } = context,
      _helped = await cloud.recover?.(terraform),
      problem = await terraform.apply().then(
        () => null,
        (error) => error,
      );
    await cloud.restart?.(context);
    if (problem) throw problem;
    return `${(await terraform.resources()).length} resources`;
  },
});

const savedDatabaseNames = async (project) =>
  (await project.names("prod")).filter((name) =>
    /^CLOUD_DATABASE_(HOST|NAME|USER|PASSWORD|SSL)$/.test(name),
  );

const infisicalCheck = (context) => ({
  name: "Terraform saves the database settings in Infisical",
  run: async () => {
    const saved = await savedDatabaseNames(context.project);
    if (saved.length < 5) throw new Error(`Infisical holds only: ${saved.join(", ") || "none"}`);
    return saved.join(", ");
  },
});

/** Where the emulator differs: a port that is not 5432, and a password it does not set */
const finishDatabase = async ({ cloud, env, project, terraform }) => {
  const { port } = await cloud.database(terraform);
  await cloud.setPassword?.(terraform, PASSWORD);
  return port === 5432 ? null : project.save(env, { CLOUD_DATABASE_PORT: String(port) });
};

const connectCheck = (context) => ({
  name: "The app connects to the database on Terraform's settings alone",
  run: async () => {
    await finishDatabase(context);
    await evaluate(context, CONNECT, "connect");
    return "connected";
  },
});

/** Done by hand where Terraform does not: prod containers read these from Infisical alone */
const saveDatabase = async ({ project }, host) =>
  (await savedDatabaseNames(project)).length ? null : project.save("prod", databaseEnv(host));

const migrateCheck = (context) => ({
  name: "The release image migrates the database, once given its certificate authority",
  required: true,
  run: async () => {
    const { cloud, env, project, terraform } = context,
      { host, port, address = host } = await cloud.database(terraform);
    await project.save(env, {
      CLOUD_DATABASE_SSL_CA: await databaseAuthority(address, port),
    });
    if (env === "prod") await saveDatabase(context, host);
    await evaluate(context, MIGRATE, "migrate");
    return "through bin/web eval: no command is generated for it";
  },
});

const hostingCheck = (context) => ({
  name: "The API answers from the cloud's container service",
  required: true,
  run: async () => {
    const { cloud } = context,
      { body } = await waitFor(
        "the API",
        async () => {
          const answer = await askWeb(cloud, "/nodes");
          return answer.status === 200 && answer;
        },
        120,
      );
    return quote(body);
  },
});

const databaseCheck = (context) => ({
  name: "The API writes to and reads from the managed database",
  run: async () => {
    const { cloud } = context,
      title = `written ${Date.now()}`,
      note = { example1: 1, example2: title, example3: 1.5 },
      { status, body } = await askWeb(cloud, "/api/note", { method: "POST", json: note });
    if (status >= 300) throw new Error(`Writing answered ${status}: ${quote(body)}`);
    if (!(await notesTitled(context, title)).length) throw new Error("The note was not read back");
    return title;
  },
});

/** Adds what the web container said to a failure */
const withLogs =
  ({ web }) =>
  async ({ message }) => {
    throw new Error(`${message}\n${await logsOf(await findContainer(web))}`);
  };

const queueCheck = (context) => ({
  name: `A message reaches its worker (${context.cloud.queueName})`,
  run: async () => {
    const title = `queued ${Date.now()}`,
      _sent = await send(context, { title }),
      began = Date.now();
    await waitFor(
      "the worker's note",
      async () => (await notesTitled(context, title)).length,
      60,
    ).catch(withLogs(context.cloud));
    return `delivered in ${Math.round((Date.now() - began) / 1000)} s`;
  },
});

const deadLetterCheck = (context) => ({
  name: "A failing message is retried, then dead-lettered",
  run: async () => {
    const { cloud } = context,
      before = await cloud.deadLetters();
    await attempt(cloud.hurryRetries);
    await send(context, { title: "fails", fail: true });
    await waitFor("a dead letter", async () => (await cloud.deadLetters()) > before, 45);
    return "in the dead-letter queue";
  },
});

const driftCheck = (context) => ({
  name: "A second plan changes nothing",
  run: async () => {
    const changes = await context.terraform.changes();
    if (changes.length) throw new Error(`Would change: ${changes.join(", ")}`);
    return "no changes";
  },
});

const destroyCheck = (context) => ({
  name: "Terraform destroys everything it made",
  always: true,
  run: async () => {
    await context.terraform.destroy();
    const left = await context.terraform.resources();
    if (left.length) throw new Error(`Left: ${left.join(", ")}`);
    return "nothing left";
  },
});

/** Removes a deployment whatever its own destroy refuses: images left, or a protected database */
const cleanUp = async ({ cloud, terraform }) => {
  await attempt(() => cloud.emptyRegistries?.(terraform));
  await cloud.removeProtected?.(terraform);
  return terraform.destroy();
};

const cleanUpCheck = (context) => ({
  name: "Clean up what destroy left",
  always: true,
  run: async () => {
    if (!(await context.terraform.resources()).length) return "nothing to do";
    await cleanUp(context);
    return "nothing left";
  },
});

/** Both envs of a release are often in one account */
const neighbourCheck = (context) => ({
  name: "The other env's queue fits beside this one in the same account",
  run: async () => {
    const { cloud, terraform, neighbour } = context,
      other = await neighbour(),
      { id } = await terraform.show(cloud.queueTarget),
      _applied = await other.apply([cloud.queueTarget]),
      { id: otherId } = await other.show(cloud.queueTarget);
    await other.forget(cloud.queueTarget);
    if (id === otherId) throw new Error(`Both envs now own one queue: ${id}`);
    return "separate queues";
  },
});

const queueChecks = (context) => {
  if (!context.cloud.queue.handler) return [queueCheck(context)];
  const neighbours = context.neighbour ? [neighbourCheck(context)] : [];
  return [queueCheck(context), deadLetterCheck(context), ...neighbours];
};

const deployChecks = (context) => [
  applyCheck(context),
  publishCheck(context),
  ...(context.env === "prod" ? [infisicalCheck(context)] : []),
  connectCheck(context),
  migrateCheck(context),
  deployedCheck(context),
  hostingCheck(context),
  databaseCheck(context),
  driftCheck(context),
  ...queueChecks(context),
  destroyCheck(context),
  cleanUpCheck(context),
];

/** Without Infisical a non-prod release has only what Terraform passes it */
const settingsCheck = (cloud) => ({
  name: "A staging container boots on the settings Terraform gives it",
  run: async () => {
    const env = { APP_ENV: "staging", ...databaseEnv("db.invalid") };
    await runImage(imageName(cloud.name, "web"), env, ["bin/web", "eval", ":ok"], {
      log: `settings_${cloud.name}`,
    });
    return "boots";
  },
});

export { cleanUp, deployChecks, settingsCheck, variablesFor, saveSettings };
