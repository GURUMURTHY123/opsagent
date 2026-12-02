# Build from the repo root:  docker build -f apps/api/Dockerfile -t opsagent-api .
FROM node:22-alpine AS build
WORKDIR /repo
COPY package.json package-lock.json* .npmrc ./
COPY apps/api/package.json apps/api/
RUN npm ci --workspace apps/api --include-workspace-root=false || npm install --workspace apps/api
COPY apps/api apps/api
RUN npx -w apps/api prisma generate && npm run build -w apps/api

FROM node:22-alpine
WORKDIR /repo
ENV NODE_ENV=production
COPY --from=build /repo/node_modules ./node_modules
COPY --from=build /repo/apps/api/node_modules ./apps/api/node_modules
COPY --from=build /repo/apps/api/dist ./apps/api/dist
COPY --from=build /repo/apps/api/prisma ./apps/api/prisma
COPY --from=build /repo/apps/api/package.json ./apps/api/package.json
WORKDIR /repo/apps/api
EXPOSE 4000
# Apply migrations, then start.
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/main.js"]
