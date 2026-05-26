FROM node:22-alpine AS builder
WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .

# Replace dev schema with production (postgresql) schema before generating
COPY prisma/schema.prod.prisma prisma/schema.prisma
RUN npx prisma generate

RUN npm run build
# Fail the build immediately if the entry point was not produced
RUN test -f dist/src/main.js || (echo "ERROR: dist/src/main.js missing after build" && exit 1)

# ── Runtime image ──────────────────────────────────────────────────────────────
FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production

COPY package*.json ./
RUN npm ci --omit=dev

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/node_modules/@prisma ./node_modules/@prisma
COPY prisma ./prisma
# Keep the prod schema as the active schema in the image
COPY prisma/schema.prod.prisma prisma/schema.prisma
# prisma.config.ts must be in the working dir so `prisma migrate deploy` can read DATABASE_URL
COPY prisma.config.ts ./

EXPOSE 3001

CMD ["sh", "-c", "npx prisma migrate deploy && node dist/src/main"]
