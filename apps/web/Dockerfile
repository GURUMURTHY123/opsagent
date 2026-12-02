# Multi-stage build for the OpsAgent web UI.
# Build from the MONOREPO ROOT so the workspace lockfile is available:
#   docker build -f apps/web/Dockerfile -t opsagent-web --build-arg NEXT_PUBLIC_API_URL=http://api:4000 .
# NEXT_PUBLIC_* vars are inlined at build time, so pass the API URL as a build arg.

# ---- deps: install workspace dependencies ----
FROM node:22-alpine AS deps
WORKDIR /repo
COPY package.json package-lock.json .npmrc ./
COPY apps/web/package.json apps/web/package.json
# --ignore-scripts keeps the image build deterministic (no postinstall hooks).
RUN npm ci --workspace apps/web --include-workspace-root=false --ignore-scripts

# ---- build: compile Next.js in standalone mode ----
FROM node:22-alpine AS build
WORKDIR /repo
ARG NEXT_PUBLIC_API_URL=http://localhost:4000
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /repo/node_modules ./node_modules
COPY package.json package-lock.json .npmrc ./
COPY apps/web ./apps/web
RUN npm run build -w apps/web

# ---- run: minimal runtime image with only the standalone output ----
FROM node:22-alpine AS run
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
RUN addgroup -S app && adduser -S app -G app
# Standalone output mirrors the monorepo layout: server.js lives under apps/web.
COPY --from=build /repo/apps/web/.next/standalone ./
COPY --from=build /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=build /repo/apps/web/public ./apps/web/public
USER app
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
