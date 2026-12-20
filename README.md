# Helpdesk: AI-Powered Support Ticket System

Mobile Application Development course, Dr. Paul Avrahami.
Assignment 1 (tag `assignment-1`): project infrastructure. Assignment 2 (tag `assignment-2`): the full helpdesk.

**Submitted by:** noa levi 214481194)_

Incoming support emails become tickets. Agents handle them in a Hebrew (RTL) web app: dashboard,
ticket list and detail, AI help (classify, summarize, suggest and polish a reply from a knowledge base),
drafts that are approved before a separate worker sends them. Email and AI run in **mock mode**,
labelled in the UI; data, permissions, drafts and the send queue are real.

| Document | What it holds |
| --- | --- |
| `project-scope.md`, `tech-stack.md`, `implementation-plan.md`, `CLAUDE.md` | Scope, technologies, phased plan, agent guidance |
| `docs/api-contract.md` | Every endpoint: input, output, status codes, who may call it |
| `docs/permissions-audit.md` | Permissions review: findings, fixes, re-tests |
| `docs/acceptance-report.md` | The 12 acceptance checks with real results and where the evidence is |
| `docs/data-grid-evidence.md` | The four Data Grid evidences (steps, queries, record ids) |
| `docs/claude-review.md` | Two documented reviews of the coding agent's output |
| `docs/handoff.md` | Short handoff: recovery, backup/restore, deployment notes, open issues |
| `docs/test-results/` | Raw output of the last automated runs (spec + JUnit) |

## Repository layout

```
.
├── client/                 React 19 + TypeScript + Tailwind 4 + shadcn/ui + React Router (Vite), Hebrew RTL
├── server/                 Node.js + Express 5 + TypeScript + Prisma 7 + Better Auth
│   ├── prisma/             schema.prisma and all migrations (committed)
│   ├── fixtures/emails/    inbound email fixtures (course-login-001, its reply, a spoofed reply)
│   ├── fixtures/seed/      knowledge base (KB-LOGIN-01 ...) and the three practice tickets
│   ├── src/app.ts          Express app (routes, auth, Origin check, errors)
│   ├── src/index.ts        API server entry
│   ├── src/worker/         outbox worker (separate process)
│   ├── src/mail/           inbound ingestion + fixture adapter, mail provider (mock)
│   ├── src/ai/             AIProvider interface, mock provider, validating AI service
│   ├── src/services/       tickets, drafts, outbox, users, audit
│   ├── src/scripts/        seed, ingest, test-db, db-check
│   └── tests/              integration tests (node:test) against helpdesk_test
├── e2e/                    Playwright browser test of the full flow (isolated services)
├── compose.yaml            PostgreSQL in Docker
└── docs/                   documents, screenshots, test results
```

## Requirements and versions

| Tool | Version used |
| --- | --- |
| Node.js | 22 LTS or newer (tested with 26.13) |
| npm | 10 or newer (tested with 12) |
| Docker Desktop / Docker Engine with Compose v2 | tested with Docker 29 |
| PostgreSQL (Docker image) | `postgres:18` |
| Prisma / @prisma/client / @prisma/adapter-pg | 7.10.1 (pinned) |
| Better Auth | 1.7.29 |
| Express / Zod | 5.3 / 4.6 |
| TypeScript | 7.0 |
| React / React Router / Tailwind CSS / Vite | 19.3 / 8.5 / 4.3 / 8.4 |
| Playwright | 1.66 (Chromium) |

Node.js was kept (the course slides use Bun; switching was optional). The slide commands map as
`bun run x` → `npm run x` and `bunx x` → `npx x`.

## Setup from a clean clone

Run from the repository root unless noted. Commands are for PowerShell.

```powershell
# 1. Environment files. Set the same DB password in both, and choose local admin/agent passwords.
Copy-Item .env.example .env
Copy-Item server/.env.example server/.env
Copy-Item server/.env.test.example server/.env.test   # test DB, test users, test ports

# 2. PostgreSQL in Docker
docker compose up -d --wait

# 3. Server: deps (also generates the Prisma Client), migrations, seed
cd server
npm install
npm run prisma:deploy     # applies all migrations, never resets data
npm run db:seed           # admin + test agent from server/.env, knowledge base, 3 practice tickets
```

Then run three processes, each in its own terminal:

```powershell
cd server; npm run dev       # API      http://localhost:3000
cd server; npm run worker    # outbox worker (MAIL_MODE=mock)
cd client; npm install; npm run dev   # client http://localhost:5173
```

`npm run db:seed` is idempotent: an existing user keeps its password and role, practice tickets are
inserted only once, and later changes made in the app are not reset.

### Environment variables (server/.env)

| Variable | Meaning |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection (database `helpdesk`) |
| `PORT`, `BETTER_AUTH_URL` | API port and public URL (3000) |
| `CLIENT_ORIGIN` | Allowed browser origin(s), comma-separated: CORS and the Origin/CSRF check |
| `BETTER_AUTH_SECRET` | Session signing secret (32+ random characters) |
| `ADMIN_*`, `AGENT_*` | Email, password, name of the seeded admin and test agent (local only) |
| `MAIL_MODE`, `AI_MODE` | `mock` (the only implemented modes) |
| `SUPPORT_EMAIL`, `MOCK_MAIL_LOG` | Sender address of replies; file where the mock provider records accepted emails |
| `WORKER_POLL_MS`, `WORKER_STALE_MS`, `MAIL_TIMEOUT_MS`, `MAIL_RETRY_BASE_MS` | Worker tuning |
| `AI_TIMEOUT_MS`, `AI_MAX_INPUT_CHARS` | AI timeout and input limit |

Never commit `.env` files. The `.env.example` files hold placeholders only.

## Addresses

| Part | URL |
| --- | --- |
| Client | http://localhost:5173 (dashboard `/`, tickets `/tickets`, users `/users` and send failures `/outbox` for admins) |
| API health | http://localhost:3000/api/health |
| PostgreSQL | `localhost:5432`, databases `helpdesk` (development) and `helpdesk_test` (tests) |
| Test services (only while tests run) | API http://localhost:3100, client http://localhost:5174 |

## Ingesting email (fixtures)

The mandatory track has no real mail provider. `npm run mail:ingest` feeds JSON fixtures through the
inbound adapter and ingestion service, exactly as a provider webhook would.

```powershell
cd server
npm run mail:ingest -- fixtures/emails/course-login-001.json        # creates the practice ticket
npm run mail:ingest -- fixtures/emails/course-login-001.json        # again: {"result":"duplicate"}
npm run mail:ingest -- fixtures/emails/course-login-001-reply.json  # customer reply (threads, or opens a linked ticket if closed)
npm run mail:ingest -- fixtures/emails/course-login-001-spoof.json  # different sender: never joins the thread
```

## The worker and recovery

`npm run worker` polls the `Outbox` table. For each due item it calls the mail provider
(`MAIL_MODE=mock`: no network; it returns a Message-ID and appends one line to `server/var/mock-mail.log`).

- **sent**: the provider confirmed. Only then are `Outbox.status` and `Message.status` `SENT`, and the
  provider's Message-ID is stored on the message (used to thread customer replies).
- **failed** (provider said no): retried with backoff up to 3 attempts, then `FAILED`.
- **unknown** (exception or timeout): `UNKNOWN`, never resent automatically.
- **crash**: an item left `SENDING` by a stopped worker becomes `UNKNOWN` when the worker starts again.

Admins see `FAILED` and `UNKNOWN` items at `/outbox` and may resend one explicitly (with a warning for
`UNKNOWN`, which may already have been delivered). Failure injection for demos: a recipient containing
`+fail` or `+unknown`, or `MOCK_MAIL_BEHAVIOR=fail|unknown`.

## Tests

All tests use the separate database `helpdesk_test` and separate ports (API 3100, client 5174).
`npm run test:db` refuses to touch any database whose name does not end in `_test`; it never resets
`helpdesk`.

```powershell
cd server; npm test          # prepares helpdesk_test (migrations + seed), then the integration tests
cd e2e; npm install; npx playwright install chromium   # first time only
cd e2e; npm test             # prepares helpdesk_test again, starts API + worker + client on test ports, runs Playwright
```

- Integration tests: `server/tests/*.test.ts` (60 tests, grouped by acceptance check). JUnit report:
  `reports/integration-junit.xml`.
- Browser test: `e2e/tests/full-flow.spec.ts`. HTML report `reports/playwright-html` (`npm run report`),
  JUnit `reports/playwright-junit.xml`, traces and screenshots of failures in `reports/playwright-artifacts`.
- If a test port is already taken, Playwright stops with an error instead of testing another service.
- Last results are copied to `docs/test-results/`; see `docs/acceptance-report.md`.

## Data Grid

Connect the IDE's Data Grid to PostgreSQL `localhost:5432`, user `postgres`, password from `.env`,
database `helpdesk` (name the connection **DEV**) and, if needed, `helpdesk_test` (name it **TEST**).
Steps and queries for the four evidences are in `docs/data-grid-evidence.md`.

## Database backup and restore

```powershell
docker exec helpdesk-postgres pg_dump -U postgres -d helpdesk -Fc -f /tmp/helpdesk.dump
docker cp helpdesk-postgres:/tmp/helpdesk.dump backups/helpdesk.dump
# restore into a new, empty database:
docker exec helpdesk-postgres createdb -U postgres helpdesk_restore
docker cp backups/helpdesk.dump helpdesk-postgres:/tmp/helpdesk.dump
docker exec helpdesk-postgres pg_restore -U postgres -d helpdesk_restore /tmp/helpdesk.dump
```

`backups/` is git-ignored. A backup was taken before the Assignment 2 migration.

## Assignment 1 material

### Notifier (Claude Code desktop notifications)

- **Installation:** first tried the `claude-notifications-go` plugin (v1.51.5). On this Windows build its
  runtime installer fails ("The object manager encountered a reparse point"), so the plugin is disabled
  and a small PowerShell notifier is used instead: `~/.claude/hooks/notify.ps1`. It shows a native
  Windows toast through `Windows.UI.Notifications`, with no extra packages.
- **Connection to Claude Code:** two hooks in `~/.claude/settings.json`:
  `Stop` runs `powershell -NoProfile -ExecutionPolicy Bypass -File "C:/Users/HP/.claude/hooks/notify.ps1" Stop`,
  and `Notification` runs the same script with `Notification`.
- **Screenshot:** `docs/screenshots/notifier.png`

### Assignment 1 checks

| # | Check | Result |
| --- | --- | --- |
| 1 | Client and server run, client gets a reply from the server | ✅ `docs/screenshots/client-home.png` |
| 2 | Database runs in Docker and keeps data after restart | ✅ `docs/screenshots/db-persist.png` |
| 3 | Migration runs, Prisma writes and reads a sample record (`npm run db:check`) | ✅ `docs/screenshots/db-check.png` |
| 4 | Notifier shows a notification after a documented event | ✅ `docs/screenshots/notifier.png` |

Since Assignment 2, `db:check` writes and reads its synthetic ticket inside a transaction that is
rolled back, so it no longer adds rows (tickets are now real data with messages and history).

## Git tags

- `assignment-1`: annotated tag on commit `d18e60c7c5a27345b47b8e41cf13c25d04c9c5bc`.
- `assignment-2`: created on the final Assignment 2 commit. The full commit ids are given in the submission form.
