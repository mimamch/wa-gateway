FROM node:24-alpine AS base
# build tools only matter if better-sqlite3 has no prebuilt binary for this platform
RUN apk add --no-cache python3 make g++ && corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches ./patches
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY docs/package.json docs/

# production dependencies of the server only
FROM base AS deps
RUN pnpm install --frozen-lockfile --prod --filter server

# build the dashboard
FROM base AS web
RUN pnpm install --frozen-lockfile --filter web
COPY apps/web apps/web
COPY apps/server/src apps/server/src
RUN pnpm --filter web build

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/apps/server/node_modules ./apps/server/node_modules
COPY apps/server/package.json apps/server/
COPY apps/server/src apps/server/src
COPY --from=web /app/apps/web/dist ./apps/web/dist
EXPOSE 5001
CMD ["node", "apps/server/src/index.ts"]
