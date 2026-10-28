# Game server image. Build context is the repo root (see docker-compose.yml):
#   docker compose up -d --build
FROM node:24-slim

# Prisma's schema engine (used by `migrate deploy`) needs OpenSSL.
RUN apt-get update && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/*
RUN corepack enable

WORKDIR /app

# Manifests first, so dependency layers are cached until they change.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/server/package.json apps/server/
COPY packages/shared/package.json packages/shared/
COPY apps/server/prisma apps/server/prisma
COPY apps/server/prisma.config.ts apps/server/

# Only the server and its workspace deps (no Expo). tsx and prisma are dev deps but run at
# runtime, so dev deps stay. `postinstall` runs `prisma generate`, which only needs some URL.
RUN DATABASE_URL=postgresql://build/unused \
  pnpm install --frozen-lockfile --filter @quiz/server...

COPY packages/shared packages/shared
COPY apps/server apps/server

WORKDIR /app/apps/server
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
EXPOSE 3000

# Apply migrations and (idempotently) sync seed questions, then serve.
CMD ["sh", "-c", "pnpm exec prisma migrate deploy && pnpm exec prisma db seed && exec pnpm exec tsx src/index.ts"]
