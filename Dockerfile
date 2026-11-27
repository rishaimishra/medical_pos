# syntax=docker/dockerfile:1
# Medical POS - Next.js 16 + Prisma 6 + PostgreSQL

FROM node:24-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS deps
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci --no-audit --no-fund

FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ARG NEXT_PUBLIC_APP_URL=http://localhost:3000
ENV NEXT_PUBLIC_APP_URL=$NEXT_PUBLIC_APP_URL
# The DB URL is a placeholder: the build never needs a live database
# (Prisma "can't reach database" lines in the build log are expected).
RUN npx prisma generate \
    && DATABASE_URL=postgresql://build:build@127.0.0.1:1/build npm run build \
    && rm -rf .next/cache

FROM base AS runner
ENV NODE_ENV=production
# Everything stays root-owned (read-only for the app user). Only the three
# runtime data directories below are writable. This deliberately stops the
# in-app "update from ZIP" feature from overwriting code inside the container.
COPY --from=builder /app ./
RUN mkdir -p storage backups .next/cache && chown -R node:node storage backups .next/cache
USER node
EXPOSE 3000
CMD ["node_modules/.bin/next", "start", "-H", "0.0.0.0", "-p", "3000"]
