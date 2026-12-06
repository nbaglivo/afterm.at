# Two images from the repository root:
#   docker build -f deploy/Dockerfile --target server -t afterm-server .
#   docker build -f deploy/Dockerfile --target web -t afterm-web .

FROM node:24-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/

FROM deps AS build-web
RUN npm ci
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/web apps/web
RUN npm run build -w @aftermath/web

FROM deps AS server
RUN npm ci --omit=dev -w @aftermath/server -w @aftermath/shared && npm cache clean --force
COPY packages/shared packages/shared
COPY apps/server apps/server
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 DATA_DIR=/data
USER node
EXPOSE 3000
CMD ["node", "apps/server/src/index.ts"]

FROM caddy:2 AS web
COPY deploy/web.Caddyfile /etc/caddy/Caddyfile
COPY --from=build-web /app/apps/web/dist /srv
