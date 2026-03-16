# syntax=docker/dockerfile:1.7

# OpenBFD - Secure AI Assistant Gateway
# Multi-stage build for minimal, secure runtime image.

# ── Stage 1: Build ──────────────────────────────────────────────
FROM node:22-bookworm-slim AS build

WORKDIR /app

# Install dependencies first (better layer caching)
COPY package.json package-lock.json* ./
RUN npm ci --ignore-scripts

# Copy source and build
COPY tsconfig.json ./
COPY src/ ./src/

RUN npm run build

# Build frontend
COPY frontend/package.json frontend/package-lock.json* ./frontend/
RUN cd frontend && npm ci

COPY frontend/ ./frontend/
RUN cd frontend && npm run build

# ── Stage 2: Production dependencies ───────────────────────────
FROM build AS deps
RUN npm ci --omit=dev --ignore-scripts

# ── Stage 3: Runtime ────────────────────────────────────────────
FROM node:22-bookworm-slim AS runtime

# Security: install minimal system deps and upgrade
RUN apt-get update && \
    DEBIAN_FRONTEND=noninteractive apt-get upgrade -y --no-install-recommends && \
    DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      curl && \
    rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy only what's needed for runtime
COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/frontend/dist ./frontend/dist
COPY --from=build --chown=node:node /app/package.json ./

# Security labels
LABEL org.opencontainers.image.source="https://github.com/msp40445-bot/openbfd" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.title="OpenBFD" \
      org.opencontainers.image.description="Secure AI Assistant Gateway"

ENV NODE_ENV=production

# Security: run as non-root user
USER node

# Health check
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:18789/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

EXPOSE 18789

CMD ["node", "dist/index.js"]
