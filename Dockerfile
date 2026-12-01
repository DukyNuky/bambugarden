# syntax=docker/dockerfile:1

# Debian statt Alpine: better-sqlite3 liefert für glibc fertige Binaries,
# unter musl müsste bei jedem Build neu kompiliert werden.
FROM node:22-bookworm-slim AS base
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ ca-certificates git \
  && rm -rf /var/lib/apt/lists/*

# --- Frontend und Server übersetzen ---
FROM base AS build
WORKDIR /app
COPY package.json package-lock.json* ./
COPY server/package.json server/
COPY web/package.json web/
RUN npm install
COPY . .
RUN npm run build --workspace=web && npm run build --workspace=server

# Stand des Images festhalten. GIT_SHA kann beim Bauen gesetzt werden; sonst
# wird der Commit aus dem mitkopierten .git-Verzeichnis gelesen. Diese Schicht
# liegt hinter "COPY . ." und wird deshalb bei jeder Quelltextänderung neu
# gebaut — die Bauzeit gehört also wirklich zu diesem Stand.
ARG GIT_SHA=""
RUN node -e "\
const {execSync}=require('child_process');\
let sha=process.env.GIT_SHA||'';\
if(!sha){try{sha=execSync('git rev-parse --short=8 HEAD',{stdio:['ignore','pipe','ignore']}).toString().trim();}catch{}}\
const pkg=require('/app/package.json');\
require('fs').writeFileSync('/app/build-info.json',JSON.stringify({\
  version:pkg.version,commit:sha||'unbekannt',buildTime:new Date().toISOString()},null,2));\
console.log(require('fs').readFileSync('/app/build-info.json','utf8'));" \
  && rm -rf /app/.git

# --- Produktionsabhängigkeiten separat, damit das Image schlank bleibt ---
FROM base AS proddeps
WORKDIR /app
COPY server/package.json ./package.json
RUN npm install --omit=dev --no-audit --no-fund

# --- Laufzeit ---
FROM node:22-bookworm-slim AS runtime
WORKDIR /app

ENV NODE_ENV=production \
    DATA_DIR=/data \
    PORT=8080 \
    HOST=0.0.0.0

RUN apt-get update \
  && apt-get install -y --no-install-recommends curl ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && groupadd --system --gid 1001 bambu \
  && useradd --system --uid 1001 --gid bambu bambu \
  && mkdir -p /data \
  && chown -R bambu:bambu /data

COPY --from=proddeps /app/node_modules ./node_modules
COPY --from=build /app/server/dist ./dist
COPY --from=build /app/web/dist ./public
COPY --from=build /app/build-info.json ./build-info.json
# Neuigkeiten, die die Oberfläche nach einem Update zeigt.
COPY CHANGELOG.md ./CHANGELOG.md
# Helfer für den Desktop: wird als Quelltext ausgeliefert, nicht ausgeführt.
COPY helper ./helper
COPY server/package.json ./package.json

USER bambu
EXPOSE 8080
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/index.js"]
