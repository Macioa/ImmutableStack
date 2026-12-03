import { AppData } from "../../readers/get_app_data";
import { generateFile } from "../index";
import { join } from "../../utils/path";

// The UI on its own: `mix release <ui>` builds it as a Node SSR server (imm_release_manager)
const gen_docker_ui_prod = async ({ UmbrellaDir, AppNameSnake }: AppData, uiName: string = "ui") => {
  const dir = join(UmbrellaDir || "", "docker/prod");
  const filename = `${AppNameSnake}_${uiName}.dockerfile`;
  const content = `# Stage 1: Build the ${uiName} component on its own: a Node server-side rendering release
FROM elixir:1.20-alpine AS builder

RUN apk add --no-cache build-base git nodejs npm && npm install -g pnpm
RUN mix local.hex --force && mix local.rebar --force

ENV MIX_ENV=prod
WORKDIR /app

COPY mix.exs mix.lock ./
COPY config config
COPY apps apps

RUN mix deps.get && cd apps && pnpm install --frozen-lockfile

# Without web in the release, ${uiName} is served by its own Node server
RUN mix release ${uiName}

# Stage 2: Node only
FROM node:22-alpine AS app

WORKDIR /app
COPY --from=builder /app/_build/prod-${uiName}/rel/${uiName} ./

ENV PORT=4100
EXPOSE 4100

CMD ["sh", "bin/${uiName}"]
`;

  return generateFile({ filename, dir, content }, "gen_docker_ui_prod");
};

export { gen_docker_ui_prod };
