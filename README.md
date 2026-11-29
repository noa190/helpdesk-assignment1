# Helpdesk: AI-Powered Support Ticket System

Assignment 1: project infrastructure (Phase 1 of `implementation-plan.md`).
Mobile Application Development course, Dr. Paul Avrahami.

**Submitted by:** noa levi 214481194)_

The planning documents are `project-scope.md`, `tech-stack.md` and `implementation-plan.md`.

## Repository layout

```
.
├── client/                 React + TypeScript + Tailwind CSS + React Router (Vite)
├── server/                 Node.js + Express + TypeScript + Prisma
│   ├── prisma/schema.prisma
│   ├── prisma/migrations/  SQL migrations (committed)
│   └── src/
│       ├── index.ts              Express app (GET /api/health, POST /api/db-check)
│       ├── lib/prisma.ts         Shared Prisma Client
│       ├── lib/db-roundtrip.ts   Writes and reads back a synthetic ticket
│       └── scripts/db-check.ts   CLI version of the same check
├── compose.yaml            PostgreSQL in Docker
├── .env.example            Database container settings
├── CLAUDE.md               Guidance for Claude Code
└── docs/screenshots/       Screenshots for the submission
```

## Requirements and versions

| Tool | Version used |
| --- | --- |
| Node.js | 22 LTS or newer (tested with 22.23) |
| npm | 10 or newer |
| Docker Desktop / Docker Engine with Compose v2 | tested with Docker 29 |
| PostgreSQL (Docker image) | `postgres:18` (18.7) |
| Prisma / @prisma/client / @prisma/adapter-pg | 7.10.1 (pinned) |
| Express | 5.3 |
| TypeScript | 7.0 |
| React / React Router / Tailwind CSS / Vite | 19.3 / 8.5 / 4.3 / 8.4 |

## Setup from a clean clone

Run every command from the repository root unless noted.

```bash
# 1. Environment files (then edit the password in both, it must be the same)
cp .env.example .env
cp server/.env.example server/.env

# 2. Start PostgreSQL in Docker and wait until it is healthy
docker compose up -d --wait

# 3. Server: install deps (also generates the Prisma Client) and apply the migration
cd server
npm install
npx prisma migrate deploy
npm run db:check          # writes and reads a synthetic ticket
npm run dev               # http://localhost:3000

# 4. Client (in a second terminal)
cd client
npm install
npm run dev               # http://localhost:5173
```

## Addresses

| Part | URL |
| --- | --- |
| Client | http://localhost:5173 |
| Client: database check page | http://localhost:5173/db-check |
| Server health | http://localhost:3000/api/health |
| Server database check | `POST http://localhost:3000/api/db-check` |
| PostgreSQL | `localhost:5432`, database `helpdesk` |

## Database (Docker)

- Image: `postgres:18`, container `helpdesk-postgres`, port `5432` (change with `POSTGRES_PORT`).
- Data is kept in the named volume `helpdesk-pgdata`, mounted at `/var/lib/postgresql`.
- Connection string: `postgresql://postgres:<password>@localhost:5432/helpdesk?schema=public`
  (user, password and database come from `.env`; the server reads `DATABASE_URL` from `server/.env`).

```bash
docker compose up -d --wait     # start
docker compose down             # stop (data stays in the volume)
docker compose down -v          # stop AND delete the data
docker exec -it helpdesk-postgres psql -U postgres -d helpdesk   # psql shell
```

## Prisma

- Schema: `server/prisma/schema.prisma` (User, Session, Ticket, Message, KnowledgeArticle).
- Migration: `server/prisma/migrations/20261129172644_init/migration.sql`.
- Write/read check: `server/src/lib/db-roundtrip.ts` creates a synthetic `Ticket`
  (`test.student@example.com`) and reads it back by id. Run it with `npm run db:check`
  or from the client page **Database check**.

## Notifier (Claude Code desktop notifications)

- **Installation:** first tried the `claude-notifications-go` plugin (v1.51.5). On this Windows build its
  runtime installer fails ("The object manager encountered a reparse point"), so the plugin is disabled
  and a small PowerShell notifier is used instead: `~/.claude/hooks/notify.ps1`. It shows a native
  Windows toast through `Windows.UI.Notifications`, with no extra packages.
- **Connection to Claude Code:** two hooks in `~/.claude/settings.json`:
  `Stop` runs `powershell -NoProfile -ExecutionPolicy Bypass -File "C:/Users/HP/.claude/hooks/notify.ps1" Stop`,
  and `Notification` runs the same script with `Notification`.
- **Event that produced the notification:** Claude Code finished a task (`Stop` hook), after the prompt "say hi".
  A `Notification` event (Claude needs permission or input) shows a second kind of toast.
- **Screenshot:** `docs/screenshots/notifier.png`

## Pre-submission checks

| # | Check | How it was tested | Result |
| --- | --- | --- | --- |
| 1 | Client and server run, client gets a reply from the server | Opened http://localhost:5173, the home page shows "Hello from the Helpdesk server" from `GET /api/health` | ✅ (screenshot `docs/screenshots/client-home.png`) |
| 2 | Database runs in Docker, reachable from the server, keeps data after restart | `docker compose down` then `docker compose up -d --wait`, then `SELECT id, subject FROM "Ticket";` still returns the rows written before | ✅ (screenshot `docs/screenshots/db-persist.png`) |
| 3 | Migration runs, Prisma writes and reads a sample record | `npx prisma migrate deploy` then `npm run db:check` prints `OK: write and read through Prisma succeeded.` | ✅ (screenshot `docs/screenshots/db-check.png`) |
| 4 | Notifier installed and shows a notification after a documented event | Gave Claude Code the task "say hi"; when it finished, the `Stop` hook showed a Windows toast "Claude finished the task" | ✅ (screenshot `docs/screenshots/notifier.png`) |
| 5 | Project can be set up from a clean clone with these instructions | Fresh `git clone`, then the steps in "Setup from a clean clone" | _TODO: confirm on your machine_ |

## Reviewing the coding agent's work

**Suggestion:** Claude Code set `datasource.url` in `server/prisma.config.ts` to `env("DATABASE_URL")`,
and added `"postinstall": "prisma generate"` to `server/package.json`.

**Problem found:** in a clean clone there is no `server/.env` yet, so `env()` throws
`PrismaConfigEnvError: Cannot resolve environment variable: DATABASE_URL`. Because `prisma generate`
runs on `postinstall`, `npm install` itself failed. This breaks pre-submission check 5.

**Fix:** use `process.env.DATABASE_URL ?? ""` instead. `prisma generate` does not need a database,
so installing now works without `.env`, while `prisma migrate` still fails with a clear message
if `DATABASE_URL` is missing.

**Why:** a fresh copy of the project must install before any secrets are configured, and the real
`.env` file is (correctly) not committed to Git.

## Known issues / not done yet

- Authentication, user management, full ticket handling, AI features and email are planned for later phases.
- The `POST /api/db-check` endpoint adds a new synthetic ticket every time it runs. It exists only
  for this assignment and will be removed later.
- Only the database runs in Docker. Dockerfiles for the client and server are planned for Phase 8.
