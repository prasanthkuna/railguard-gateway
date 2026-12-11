# Railguard API Dockerfile
# Build the API service without requiring Encore CLI locally

FROM oven/bun:1.3.4-slim AS base
WORKDIR /app

# Install dependencies
FROM base AS deps
COPY package.json bun.lockb ./
COPY apps/api/package.json ./apps/api/
COPY packages/*/package.json ./packages/*/
RUN bun install --frozen-lockfile

# Build stage
FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Production stage
FROM base AS runner
ENV NODE_ENV=production
ENV PAYMENT_MODE=demo
ENV ALLOW_DEV_HEADER_AUTH=true
ENV X402_GUARD_ENABLED=false

COPY --from=builder /app/apps/api ./apps/api
COPY --from=builder /app/packages ./packages
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./
COPY --from=builder /app/encore.app ./

# Install Encore CLI in container
RUN apt-get update && \
    apt-get install -y curl && \
    curl -L https://encore.dev/install.sh | bash && \
    rm -rf /var/lib/apt/lists/*

ENV PATH="/root/.encore/bin:${PATH}"

EXPOSE 4000

# Run migrations on startup, then start API
CMD /root/.encore/bin/encore db migrate && \
    /root/.encore/bin/encore run --port 4000
