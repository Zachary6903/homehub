# syntax=docker/dockerfile:1
# HomeHub — self-hosted family calendar & household command center.
# Multi-stage build: compile in a full Node image, ship only production dependencies and built files.

ARG NODE_IMAGE=node:22-bookworm-slim

# ---------- build ----------
FROM ${NODE_IMAGE} AS build
WORKDIR /src
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm_config_fund=false npm_config_audit=false
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY web/package.json web/
# --ignore-scripts: native modules (better-sqlite3, sharp, rolldown) ship prebuilt binaries; nothing needs compiling.
RUN npm ci --ignore-scripts
COPY server server
COPY web web
RUN npm run build --workspace web && npm run build --workspace server

# ---------- production dependencies only ----------
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
ENV npm_config_fund=false npm_config_audit=false
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY web/package.json web/
# Afterwards keep only this platform's SQLite binary and drop the bundled C sources (~20 MB).
RUN npm ci --omit=dev --ignore-scripts --workspace server --include-workspace-root=false \
 && npm cache clean --force \
 && cd node_modules/better-sqlite3 && rm -rf deps src \
 && find prebuilds -type f ! -name "$(node -p "process.platform + '-' + process.arch").node" -delete

# ---------- runtime ----------
FROM ${NODE_IMAGE}
ARG HOMEHUB_VERSION=1.0.0
LABEL org.opencontainers.image.title="HomeHub" \
      org.opencontainers.image.description="Self-hosted smart family calendar and household command center" \
      org.opencontainers.image.version="${HOMEHUB_VERSION}"

# tini reaps zombies and forwards SIGTERM so HomeHub can close the database cleanly.
RUN apt-get update && apt-get install -y --no-install-recommends tini ca-certificates && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY --from=deps /app/node_modules node_modules
COPY --from=build /src/server/dist server/dist
COPY --from=build /src/server/package.json server/package.json
COPY --from=build /src/web/dist web/dist
COPY package.json ./

ENV NODE_ENV=production \
    PORT=3000 \
    HOMEHUB_VERSION=${HOMEHUB_VERSION} \
    HOMEHUB_WEB_DIR=/app/web/dist \
    HOMEHUB_CONFIG_DIR=/config \
    HOMEHUB_DATA_DIR=/data \
    HOMEHUB_PHOTOS_DIR=/photos \
    HOMEHUB_BACKUPS_DIR=/backups \
    HOMEHUB_LOGS_DIR=/logs \
    HOMEHUB_IMPORTS_DIR=/imports \
    NODE_OPTIONS=--max-old-space-size=512

# Default to the unprivileged "node" user; TrueNAS deployments override this with the apps user (568).
RUN mkdir -p /config /data /photos /backups /logs /imports && chown node:node /config /data /photos /backups /logs /imports
USER node

EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "server/dist/index.js"]
