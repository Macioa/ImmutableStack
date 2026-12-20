/**
 * Writes the shared Elixir (and mobile) build and runtime stage dockerfiles in docker/shared that every component builds from.
 *
 * @module generators/init_docker/gen_docker_shared
 * @example
 * ```ts
 * import { gen_docker_shared } from "@/generators/init_docker/gen_docker_shared";
 * await gen_docker_shared(appData);
 * ```
 */
import { generateFile, generateFileOnce } from "@/generators/index";
import { AppData } from "@/readers/get_app_data";
import { MAILPIT_VERSION } from "@/generators/add_auth/add_auth_mailpit";
import { IMAGES, CONTAINER_PORT, SYNTAX, buildEnvRun } from "./docker_names";

/** Built once and shared by every Elixir component: each one only adds `mix release <name>` */
const elixirShared = () => `${SYNTAX}
# Shared Elixir stages (Alpine). Components build FROM elixir_build and elixir_runtime;
# compose builds each stage once, and a release dockerfile inlines them.
#   elixir_toolchain: OS packages, Hex and Rebar (also the dev container that mounts the source)
#   elixir_deps:      dependencies, cached until a manifest or config changes
#   elixir_build:     the whole umbrella compiled, ready for any component's release. Secrets
#                     compile into <App>.Secrets here, from the build_env build secret (a dotenv
#                     file: INFISICAL_CLIENT_ID/_SECRET/_PROJECT_ID, SECRET_KEY_BASE, <GROUP>_<KEY>),
#                     mounted for this one RUN only: no layer or runtime env holds it
#   elixir_server:    the whole umbrella as one server (the single server compose)
#   elixir_runtime:   what a release needs to run

FROM ${IMAGES.elixir} AS elixir_toolchain
RUN apk add --no-cache build-base git nodejs npm bash postgresql-dev inotify-tools && npm install -g pnpm && \\
    mix local.hex --force && mix local.rebar --force
WORKDIR /app

# Only dependency manifests, so a source edit does not invalidate the deps layer
FROM ${IMAGES.alpine} AS elixir_manifests
COPY apps /apps
RUN find /apps -type f ! -name mix.exs ! -name package.json ! -name pnpm-lock.yaml ! -name pnpm-workspace.yaml -delete

FROM elixir_toolchain AS elixir_deps
ARG MIX_ENV=prod
ENV MIX_ENV=$MIX_ENV
COPY mix.exs mix.lock ./
COPY config config
COPY --from=elixir_manifests /apps apps
RUN mix deps.get && mix deps.compile --skip-umbrella-children

FROM elixir_deps AS elixir_build
COPY apps apps
${buildEnvRun("mix compile && mix phx.digest")}

FROM elixir_build AS elixir_server
# Every app runs here, so every spec is written (when auto_swagger is on)
RUN mix swagger.update --auto
ENV PHX_SERVER=true PORT=${CONTAINER_PORT}
EXPOSE ${CONTAINER_PORT}
CMD ["sh", "-c", "mix ecto.migrate --no-compile && mix phx.server --no-compile --no-deps-check"]

FROM ${IMAGES.alpine} AS elixir_runtime
RUN apk add --no-cache libstdc++ openssl ncurses-libs ca-certificates && \\
    addgroup -S app && adduser -S -G app -h /app app
WORKDIR /app
USER app
ENV PHX_SERVER=true PORT=${CONTAINER_PORT}
EXPOSE ${CONTAINER_PORT}
`;

/** A UI release is a Node server-side rendering server (imm_release_manager) */
const nodeShared = () => `${SYNTAX}
# Shared Node runtime (Alpine) for UI components; their release is built in elixir_build
FROM ${IMAGES.node} AS node_runtime
WORKDIR /app
RUN chown node:node /app
USER node
ENV NODE_ENV=production PORT=${CONTAINER_PORT}
EXPOSE ${CONTAINER_PORT}
`;

/** One stage per set of aspects: two vector databases share the one pg_vector image */
const postgresShared = () => `${SYNTAX}
# Shared Postgres stages (Alpine). Each database component builds FROM one of them, so every
# database with the same aspects shares one image.
#   pg, pg_time_series (TimescaleDB), pg_vector (pgvector), pg_time_series_vector

FROM ${IMAGES.postgres} AS pg_base
# POSTGRES_DATABASES=a,b creates several databases on one server (the single server compose)
COPY --chmod=755 <<'EOF' /docker-entrypoint-initdb.d/00_databases.sh
#!/bin/sh
set -e
for db in $(echo "\${POSTGRES_DATABASES:-}" | tr ',' ' '); do
  psql -U "$POSTGRES_USER" -tc "SELECT 1 FROM pg_database WHERE datname = '$db'" | grep -q 1 || \\
    psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -c "CREATE DATABASE \\"$db\\""
done
EOF
HEALTHCHECK --interval=2s --timeout=3s --retries=30 CMD pg_isready -h 127.0.0.1 -U "$POSTGRES_USER"

FROM pg_base AS pg

FROM ${IMAGES.postgres} AS pg_vector_build
RUN apk add --no-cache build-base git && \\
    git clone --depth 1 --branch v${IMAGES.pgvector} https://github.com/pgvector/pgvector.git /pgvector && \\
    cd /pgvector && make with_llvm=no && make install with_llvm=no DESTDIR=/out

FROM pg_base AS pg_vector
COPY --from=pg_vector_build /out/usr/local /usr/local

FROM ${IMAGES.timescale} AS pg_time_series
COPY --from=pg_base /docker-entrypoint-initdb.d/00_databases.sh /docker-entrypoint-initdb.d/
HEALTHCHECK --interval=2s --timeout=3s --retries=30 CMD pg_isready -h 127.0.0.1 -U "$POSTGRES_USER"

FROM pg_time_series AS pg_time_series_vector
COPY --from=pg_vector_build /out/usr/local /usr/local
`;

/** Local email inbox; compose runs it only with the dev profile, never in production */
const mailpitShared = () => `${SYNTAX}
# Shared Mailpit (Alpine): web UI and send API on 8025, SMTP on 1025. Dev only.
FROM axllent/mailpit:v${MAILPIT_VERSION} AS mailpit
`;

/**
 * Written when the first mobile app is added, never by init: Android needs a large Ubuntu image
 */
const mobileShared = () => `${SYNTAX}
# Shared mobile stages (${IMAGES.android}: Ubuntu, JDK, Android SDK, Node).
# Mobile components build FROM mobile_deps; a release dockerfile inlines them.
# Android only: iOS builds need macOS and Xcode.
#   mobile_toolchain: the Android image with pnpm
#   mobile_deps:      the apps/ workspace's packages, cached until a manifest changes

FROM ${IMAGES.android} AS mobile_toolchain
RUN npm install -g pnpm
WORKDIR /app

FROM mobile_toolchain AS mobile_deps
COPY apps/package.json apps/pnpm-lock.yaml apps/pnpm-workspace.yaml apps/
# The workspace's storeDir is the host's: the build keeps its own store in a cache mount
RUN --mount=type=cache,target=/pnpm/store cd apps && \\
    pnpm install --frozen-lockfile --store-dir /pnpm/store --config.package-import-method=copy
`;

const MOBILE_SHARED: [string, () => string] = ["mobile.dockerfile", mobileShared];

const SHARED: [string, () => string][] = [
  ["elixir.dockerfile", elixirShared],
  ["node.dockerfile", nodeShared],
  ["postgres.dockerfile", postgresShared],
  ["mailpit.dockerfile", mailpitShared],
];

const gen_docker_shared = (appData: AppData) =>
  Promise.all(
    SHARED.map(([filename, content]) =>
      generateFile({ dir: appData.SharedDir, filename, content: content() }, "gen_docker_shared"),
    ),
  ).then((files) => files.flat());

/** Once: a project's copy may hold changes */
const gen_docker_shared_mobile = (appData: AppData) =>
  generateFileOnce(
    { dir: appData.SharedDir, filename: MOBILE_SHARED[0], content: MOBILE_SHARED[1]() },
    "gen_docker_shared_mobile",
  );

export { gen_docker_shared, gen_docker_shared_mobile, SHARED, MOBILE_SHARED };
