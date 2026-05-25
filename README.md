# Poker App

A real-time Texas Hold'em poker app built with Next.js (frontend) and NestJS (backend), using Socket.io for live gameplay, Prisma for data, and Redis for in-memory game state.

---

## Stack

| Layer | Tech |
|---|---|
| Frontend | Next.js 15, Tailwind CSS v4, Zustand |
| Backend | NestJS 11, Socket.io, Prisma 7 |
| Database (dev) | SQLite via LibSQL adapter |
| Database (prod) | PostgreSQL |
| Cache / Game state | Redis (in-memory fallback when unavailable) |
| Auth | JWT (RS256) |

---

## Local Development

### Prerequisites

- Node.js 22+
- (Optional) Redis — game state falls back to in-memory if Redis is not running

### Backend

```bash
cd backend
cp .env.example .env       # edit JWT_SECRET at minimum
npm install
npx prisma migrate dev      # creates prisma/dev.db
npm run start:dev
```

Runs at `http://localhost:3001`.

### Frontend

```bash
cd frontend
cp .env.example .env.local  # already points to localhost:3001
npm install
npm run dev
```

Runs at `http://localhost:3000`.

---

## Docker (self-hosted)

Starts PostgreSQL, Redis, and the backend together:

```bash
cp .env.example .env        # set JWT_SECRET
docker compose up --build
```

The backend is available at `http://localhost:3001`.  
Point the frontend's `NEXT_PUBLIC_BACKEND_URL` at that address before deploying it.

---

## Deployment

### Backend → Railway

1. Create a new Railway project and add a **PostgreSQL** plugin and a **Redis** plugin.
2. Connect your GitHub repo and set the root directory to `backend/`.
3. Railway auto-detects the `Dockerfile` — no extra build config needed.
4. Add environment variables:

   | Variable | Value |
   |---|---|
   | `DATABASE_URL` | Auto-filled by Railway PostgreSQL plugin |
   | `REDIS_URL` | Auto-filled by Railway Redis plugin |
   | `JWT_SECRET` | A long random string |
   | `PORT` | `3001` |

5. Deploy. The `CMD` in the Dockerfile runs `prisma migrate deploy` before starting the server.

### Frontend → Vercel

1. Import the repo in Vercel and set the root directory to `frontend/`.
2. Add environment variables:

   | Variable | Value |
   |---|---|
   | `NEXT_PUBLIC_BACKEND_URL` | Your Railway backend URL (e.g. `https://poker-backend.railway.app`) |

3. Deploy.

---

## Project Structure

```
poker-app/
├── backend/
│   ├── prisma/
│   │   ├── schema.prisma          # SQLite (dev)
│   │   └── schema.prod.prisma     # PostgreSQL (prod — Dockerfile swaps this in)
│   ├── src/
│   │   ├── modules/
│   │   │   ├── auth/              # Registration, login, JWT
│   │   │   ├── room/              # Room CRUD, bot management
│   │   │   ├── game/              # Hand evaluator, game engine, Redis state, bot AI
│   │   │   └── gateway/           # Socket.io gateway (real-time game events)
│   │   └── prisma/                # PrismaService (libsql dev / postgres prod)
│   ├── Dockerfile
│   └── railway.json
├── frontend/
│   ├── src/app/
│   │   ├── login/
│   │   ├── register/
│   │   ├── lobby/
│   │   └── room/[code]/
│   │       ├── page.tsx           # Waiting room
│   │       └── game/page.tsx      # Live poker table
│   ├── vercel.json
│   └── .env.example
└── docker-compose.yml
```

---

## Game Features

- Texas Hold'em: pre-flop → flop → turn → river → showdown
- Up to 9 players per table (human + bots)
- Bot AI with randomised fold / call / raise decisions
- Chip persistence: balances saved after every hand and at game end
- Disconnect handling: folded automatically after a 10-second grace period
- Mobile-friendly UI (tested at 390 px / iPhone 15)
