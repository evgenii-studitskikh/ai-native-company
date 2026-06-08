# Run the orchestrator worker (tsx) from the monorepo root context.
FROM node:22-alpine
RUN apk add --no-cache libc6-compat && corepack enable
WORKDIR /app

COPY . .
RUN pnpm install --no-frozen-lockfile

ENV NODE_ENV=production
# main.ts applies DB migrations on startup, then polls for goals.
CMD ["pnpm", "--filter", "@anc/worker", "start"]
