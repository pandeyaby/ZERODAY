FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-bookworm-slim AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:22-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV ZERODAY_DATA_DIR=/data
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 python3-venv \
  && rm -rf /var/lib/apt/lists/* \
  && mkdir -p /data \
  && addgroup --system --gid 1001 nodejs \
  && adduser --system --uid 1001 zeroday

COPY --from=builder /app/public ./public
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/data ./data
COPY --from=builder /app/grammars ./grammars
COPY --from=builder /app/scripts/desk-server.mjs ./desk-server.mjs

RUN chown -R zeroday:nodejs /app /data

USER zeroday
EXPOSE 3000
VOLUME ["/data"]
# Always asks for a token: inside a container every request looks local.
CMD ["node", "desk-server.mjs", "standalone"]
