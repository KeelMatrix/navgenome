FROM node:24.21.0-bookworm-slim AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN sha256sum package-lock.json > /tmp/navgenome-lock.sha256 \
    && npm ci --no-audit --no-fund --maxsockets=4 \
    && sha256sum --check /tmp/navgenome-lock.sha256

FROM dependencies AS source
ENV NODE_OPTIONS=--max-old-space-size=768
COPY . .

FROM source AS verification
RUN npm run verify:headless

FROM source AS production
ARG BASE=/
RUN npm run build -- --base="$BASE"

FROM node:24.21.0-bookworm-slim AS runtime
ARG BASE=/
ENV NAVGENOME_BASE=$BASE
WORKDIR /app
COPY --from=production /app/dist ./dist
COPY scripts/serve-static.mjs ./serve-static.mjs
USER node
EXPOSE 4173
CMD ["sh", "-c", "exec node serve-static.mjs --host 0.0.0.0 --base \"$NAVGENOME_BASE\""]
