# The website and the worker for a server, in one package. Which of the two runs is chosen by the command:
#   sh /app/scripts/website.sh        or        sh /app/scripts/worker.sh

FROM node:22-trixie-slim AS build
ENV NEXT_TELEMETRY_DISABLED=1
# PostgreSQL is only here to build: Next.js prepares pages, and for that it reads a new database without shops.
# Its password protects nothing: the database is gone when the package is ready.
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates postgresql-17
WORKDIR /app
COPY package.json package-lock.json ./
COPY frontend/package.json frontend/
COPY backend/package.json backend/prisma.config.ts backend/
COPY backend/prisma backend/prisma
COPY backend/src/config.ts backend/src/env-file.ts backend/src/
RUN npm ci --no-audit --no-fund
COPY . .
ENV DATABASE_OWNER_URL=postgresql://postgres:build@127.0.0.1:5432/postgres \
    DATABASE_URL=postgresql://ceyliving_app:build@127.0.0.1:5432/postgres
RUN service postgresql start \
  && su postgres -c "psql -c \"ALTER USER postgres PASSWORD 'build'\" -c \"CREATE ROLE ceyliving_app LOGIN PASSWORD 'build'\"" \
  && (cd backend && npx prisma migrate deploy) \
  && npm run build \
  && npm prune --omit=dev --ignore-scripts --no-audit --no-fund \
  && rm -rf frontend/.next/cache frontend/.next/dev

FROM node:22-trixie-slim
# pg_dump makes the backups. The certificates prove that the database is the real one.
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates postgresql-client-17 \
  && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=8080 PGSSLROOTCERT=/etc/ssl/certs/ca-certificates.crt
WORKDIR /app
COPY --from=build --chown=node:node /app /app
USER node
EXPOSE 8080
CMD ["sh", "/app/scripts/website.sh"]
