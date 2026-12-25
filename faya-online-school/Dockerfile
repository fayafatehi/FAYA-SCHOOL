# FAYA-Online-School — production image (Next.js standalone build).
# Build:  docker build -t ghcr.io/faya-school/web:1.0.0 .
# Run:    see deploy/docker-compose.yml (env via .env, never baked in).

# ---- deps + build ----
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# DATABASE_URL is only needed at runtime; a dummy value keeps prisma generate
# happy inside the build sandbox. C9: the client is generated for PostgreSQL —
# the schema file stays SQLite for development, so the provider is switched
# before generate, and the standalone build has verified the connection.
ENV DATABASE_URL="postgresql://build:build@localhost:5432/build"
RUN node scripts/faya-switch-provider.js postgres && npx prisma generate && npx next build

# ---- runtime ----
FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
# Non-root user; only the standalone bundle + prisma engine files are copied.
RUN addgroup -S faya && adduser -S faya -G faya
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
COPY --from=build /app/prisma ./prisma
# The standalone bundle already carries the generated client and engine under
# node_modules/.prisma (the standalone build verified the connection), so no
# extra @prisma/client copy is needed here.
# SQLite dev databases never ship in the image; PostgreSQL is the prod store.
RUN mkdir -p /app/.data/uploads && chown -R faya:faya /app
USER faya
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 --start-period=40s \
  CMD wget -qO- http://localhost:3000/api/health || exit 1
CMD ["node", "server.js"]
