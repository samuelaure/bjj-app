# One image for the API and the built PWA (the API serves it; see app.factory.ts serveWebApp).
# Targets:
#   runtime — what runs (default)
#   migrate — runs `prisma migrate deploy` once per deploy, before the API starts. Separate
#             target because the Prisma CLI is a dev dependency and has no place in the runtime.

FROM node:22-alpine AS build
RUN corepack enable
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm --filter @bjj/shared build \
 && pnpm --filter @bjj/api build \
 && pnpm --filter @bjj/web build \
 # --legacy: pnpm 10 otherwise requires inject-workspace-packages for `deploy`.
 && pnpm --filter @bjj/api deploy --prod --legacy /out

FROM build AS migrate
WORKDIR /repo/apps/api
CMD ["npx", "prisma", "migrate", "deploy"]

FROM node:22-alpine AS runtime
ENV NODE_ENV=production WEB_DIST=/app/web
WORKDIR /app
COPY --from=build --chown=node:node /out ./
COPY --from=build --chown=node:node /repo/apps/web/dist ./web
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
CMD ["node", "--enable-source-maps", "dist/main.js"]
