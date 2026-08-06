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
RUN bun install --frozen-lockfile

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
