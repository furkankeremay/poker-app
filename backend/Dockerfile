FROM node:20-alpine
WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .

# Use production schema (postgresql) before generating client
COPY prisma/schema.prod.prisma prisma/schema.prisma

RUN npx prisma generate --config prisma.config.ts

RUN npm run build

# Verify build output exists before starting
RUN ls -la dist/ && test -f dist/src/main.js || (echo "ERROR: dist/src/main.js not found" && exit 1)

EXPOSE 3001

CMD ["sh", "-c", "npx prisma migrate deploy && node dist/src/main.js"]
