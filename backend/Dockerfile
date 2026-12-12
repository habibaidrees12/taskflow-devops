# ---------------------------------------------------------------------------
# Backend API (Node.js 20) - multi-stage build
#   deps        -> installs all npm packages (cached layer)
#   test        -> image used by the Jenkins "Test" stage (runs Jest)
#   production  -> small final image with only runtime dependencies
# ---------------------------------------------------------------------------
FROM node:20-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# ---- Test image: `docker build --target test` then `docker run` it ----------
FROM deps AS test
COPY . .
ENV NODE_ENV=test
CMD ["npm", "test"]

# ---- Production image -------------------------------------------------------
FROM node:20-alpine AS production
ARG APP_VERSION=dev
ENV NODE_ENV=production \
    APP_VERSION=${APP_VERSION} \
    PORT=5000
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src ./src
COPY scripts ./scripts
# Run as the unprivileged "node" user instead of root
USER node
EXPOSE 5000
# Docker marks the container "healthy" only when the API can reach DB + Redis
HEALTHCHECK --interval=10s --timeout=5s --start-period=20s --retries=5 \
  CMD wget -qO- http://localhost:5000/api/health > /dev/null || exit 1
CMD ["node", "src/server.js"]
