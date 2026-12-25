# syntax=docker/dockerfile:1

ARG NODE_VERSION=24.19.0
ARG BUN_VERSION=1.3.14

FROM node:${NODE_VERSION}-slim AS deps
ARG BUN_VERSION
WORKDIR /app

# better-sqlite3 uses a native addon. Prebuilt binaries are normally used;
# build tools keep the install reproducible when a prebuild is unavailable.
RUN apt-get update && apt-get install -y --no-install-recommends \
      python3 make g++ \
    && rm -rf /var/lib/apt/lists/* \
    && npm install --global "bun@${BUN_VERSION}"

COPY package.json bun.lock ./
# better-sqlite3 downloads a prebuilt addon and compiles it when that fails.
# Compiling needs node-gyp, which npm bundles, and the headers of this image.
ENV npm_config_nodedir=/usr/local
RUN ln -s /usr/local/lib/node_modules/npm/node_modules/node-gyp/bin/node-gyp.js \
      /usr/local/bin/node-gyp

# On slow networks a stalled download can block the install forever. Stop such
# an attempt and start over; the cache mounts keep finished downloads, also
# between builds. Loading the addon proves that its install script succeeded:
# a repeated "bun install" does not run a failed script again.
RUN --mount=type=cache,target=/root/.bun/install/cache \
    --mount=type=cache,target=/root/.npm \
    for attempt in 1 2 3 4 5; do \
      rm -rf node_modules; \
      timeout --kill-after=10 300 \
        bun install --frozen-lockfile --network-concurrency=8 --backend=copyfile \
        && node -e 'const { createRequire } = require("node:module"); \
             const Database = createRequire(require.resolve("@prisma/adapter-better-sqlite3"))("better-sqlite3"); \
             new Database(":memory:").close();' \
        && exit 0; \
      echo "Dependency install attempt ${attempt} failed or timed out"; \
    done; \
    exit 1

FROM node:${NODE_VERSION}-slim AS builder
ARG BUN_VERSION
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm install --global "bun@${BUN_VERSION}"

COPY --from=deps /app/node_modules ./node_modules
COPY . .

ENV DATABASE_URL=file:/app/db/custom.db
RUN bun run db:generate
RUN bun run build

# Bake a fresh schema into a template database. The runtime entrypoint copies
# it into the mounted db/ directory on first start.
RUN mkdir -p /app/db-template /app/db \
    && bun run db:push \
    && cp /app/db/custom.db /app/db-template/custom.db

FROM node:${NODE_VERSION}-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=127.0.0.1
ENV DATABASE_URL=file:/app/db/custom.db

COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/db-template/custom.db /app/db-template/custom.db

COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh

VOLUME ["/app/db"]
EXPOSE 3000

ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["node", "server.js"]
