# Build + run the Next.js dashboard from the monorepo root context.
FROM node:22-alpine
RUN apk add --no-cache libc6-compat && corepack enable
WORKDIR /app

# Install all workspace deps (dev included — needed to build).
COPY . .
RUN pnpm install --no-frozen-lockfile

# Build the dashboard.
RUN pnpm --filter @anc/web build

ENV NODE_ENV=production
EXPOSE 3000
CMD ["pnpm", "--filter", "@anc/web", "start"]
