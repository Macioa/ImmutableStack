import { generateFile } from "../index";
import { join } from "../../utils/path";
import { ApiAppData } from "./add_api_endpoint";

// Same port and env var resolve_api_port chose for dev, which runtime.exs reads in prod
const add_api_docker_prod = async ({ UmbrellaDir, AppNameSnake, ApiNameSnake, ApiPort: port, ApiPortEnv: portEnv }: ApiAppData) => {
  const dir = join(UmbrellaDir || "", "docker/prod");
  const apiAppName = `${AppNameSnake}_${ApiNameSnake}`;
  const filename = `${apiAppName}.dockerfile`;

  const content = `# Stage 1: Build Elixir/Phoenix
FROM elixir:1.20-alpine AS builder

# Install OS dependencies
RUN apk add --no-cache build-base git npm nodejs postgresql-dev && npm install -g pnpm
RUN mix local.hex --force

# Set environment
ENV MIX_ENV=prod

# Set workdir
WORKDIR /app

# Copy umbrella root config + subapp definitions
COPY mix.exs mix.lock ./
COPY config config
COPY apps apps

# Install hex + rebar and fetch dependencies
RUN mix local.hex --force && \\
    mix local.rebar --force && \\
    mix deps.get

# Compile entire umbrella
RUN mix compile

# Build release for ${apiAppName} only (imm_release_manager component ${ApiNameSnake})
RUN mix release ${ApiNameSnake}

# Stage 2: Minimal Runtime  
FROM alpine:latest AS app

# Install runtime dependencies
RUN apk add --no-cache libstdc++ openssl ncurses-libs ca-certificates

# Set workdir
WORKDIR /app

# Copy the release from the builder stage
COPY --from=builder /app/_build/prod-${ApiNameSnake}/rel/${ApiNameSnake} ./

# Expose port
EXPOSE ${port}

# Set default env vars
ENV ${portEnv}=${port}
ENV DATABASE_URL="ecto://postgres:postgres@localhost/${AppNameSnake}_db"
ENV SECRET_KEY_BASE="test-secret-key-base-change-in-production-use-mix-phx-gen-secret"

# Run the release
CMD ["bin/${ApiNameSnake}", "start"]
`;

  return generateFile({ filename, dir, content }, "add_api_docker_prod");
};

export { add_api_docker_prod };

