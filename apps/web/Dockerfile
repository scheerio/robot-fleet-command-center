# The console: built with Vite, served by Caddy (which also terminates HTTPS and proxies the
# API and WebSocket to the fleet server). Build from the repo root:
#   docker build -f apps/web/Dockerfile .
FROM node:26.14.0-alpine AS build
WORKDIR /repo
# Node 26 no longer bundles Corepack, so install the pnpm version pinned in package.json's
# packageManager (build stage only; the final image is Caddy with static files).
RUN npm install -g pnpm@12.26.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --filter web
COPY contracts contracts
COPY apps/web apps/web
RUN pnpm --filter web build

FROM caddy:2.11.9-alpine
COPY --from=build /repo/apps/web/dist /srv
COPY deploy/Caddyfile /etc/caddy/Caddyfile
