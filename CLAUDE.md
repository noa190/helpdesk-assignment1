# CLAUDE.md

This file gives Claude Code guidance for working in this repository.

## Project

An AI-powered ticket management system for support emails. Incoming emails become tickets. AI classifies each ticket, summarizes it and suggests replies using a knowledge base. Agents manage tickets through a Hebrew (RTL) web app.

Assignments 1 and 2 are done (tags `assignment-1`, `assignment-2`). Email and AI run in mock mode (`MAIL_MODE=mock`, `AI_MODE=mock`), labelled in the UI. The source-of-truth documents are:

- `project-scope.md`: the problem, features, statuses, categories, roles and the Assignment 2 decisions
- `tech-stack.md`: the chosen technologies
- `implementation-plan.md`: the phased task checklist. Tick items (`- [x]`) as they are completed.
- `docs/api-contract.md`: every endpoint. Update it when an endpoint changes.
- `docs/permissions-audit.md`, `docs/acceptance-report.md`, `docs/handoff.md`

## Tech Stack

- **Frontend**: React + TypeScript, Tailwind CSS, shadcn/ui, React Hook Form + Zod, React Router (`/client`)
- **Backend**: Node.js + Express 5 + TypeScript (`/server`), Zod validation
- **Database**: PostgreSQL via Prisma ORM (migrations only; never reset the dev DB)
- **Auth**: Better Auth 1.7 (email/password), database sessions, cookie cache off, sign-up disabled
- **AI**: `AIProvider` interface, mock provider; a real Claude provider would run only on the server
- **Email**: provider-neutral ingestion + fixture adapter; `MailProvider` with a mock; outbox worker
- **Tests**: `node:test` integration tests and Playwright against `helpdesk_test`

## Domain Rules

- Ticket statuses: `OPEN`, `RESOLVED`, `CLOSED`. Allowed: OPEN→RESOLVED, RESOLVED→OPEN, RESOLVED→CLOSED. CLOSED is final.
- Ticket categories: `GENERAL_QUESTION` (default), `TECHNICAL_QUESTION`, `REFUND_REQUEST`.
- Every ticket change sends `version`; a stale version is 409. Tickets and history are never deleted.
- Every ticket change writes an `AuditEvent` (actor USER or SYSTEM). Never put message bodies or secrets in audit details or logs.
- Roles:
  - **Admin**: seeded. Manages agent users, sees outbox failures.
  - **Agent**: created by an admin. Views and manages all tickets.
- Admin-only endpoints use `requireAdmin` on the server; pages also go under `RequireAdmin` in `client/src/main.tsx`.
- Every write request must come from an allowed Origin (`requireTrustedOrigin`); bodies are JSON.
- Threading: known Message-ID AND the ticket's customer address. Reply to a closed ticket → new ticket with `parentTicketId`.
- Replies: draft → agent approval (idempotency key) → Message QUEUED + one Outbox row in one transaction → worker. `SENT` only after the provider confirms; `UNKNOWN` is never resent automatically.
- AI never changes data or sends email; agents approve. Validate AI output, cite only existing messages / KB articles.

## Conventions

- Monorepo layout: `/client`, `/server`, `/e2e`, each with its own `package.json`.
- Use TypeScript everywhere and avoid `any`.
- Keep secrets in `.env` files (`server/.env`, `server/.env.test`, root `.env`). Never commit them. Keep the `.env*.example` files current.
- Validate input with Zod (`parseInput`), throw `HttpError` helpers; errors are `{error, code, details?}`.
- Frontend pages need loading, empty and error states (`components/States.tsx`); messages are shown as plain text.
- UI text is Hebrew; use logical Tailwind classes (`ms-`, `me-`, `text-start`).
- Build UI from shadcn/ui components in `client/src/components/ui`. `@/` is an alias for `client/src/`.
- Build forms with React Hook Form and a Zod schema (see `LoginPage.tsx`, `UsersPage.tsx`).

## Project Structure

```
client/src/
  main.tsx               router (RTL Direction provider): /login; /, /tickets, /tickets/:id, /db-check in RequireAuth; /users, /outbox also in RequireAdmin
  api.ts                 apiRequest (JSON, credentials: include, ApiError with status/code)
  lib/labels.ts          Hebrew labels, allowed transitions, errorText(code)
  pages/                 DashboardPage, TicketsPage (filters in the URL), TicketDetailPage (status, AI panel, draft editor, approval dialog, history), UsersPage, OutboxPage, LoginPage
server/src/
  app.ts                 createApp({aiProvider?}): requestLog, CORS, Origin check, Better Auth, requireAuth, routes, error handler
  index.ts               API entry; worker/index.ts worker entry
  lib/env.ts             loads ENV_FILE (default .env); lib/prisma.ts shared client; lib/auth.ts Better Auth; lib/errors.ts
  middleware/            auth (requireAuth, requireAdmin), origin (CSRF, JSON), request-log
  routes/                tickets.ts (tickets, drafts, AI), admin.ts (users, outbox)
  services/              tickets, drafts, outbox, users, audit
  mail/                  ingest.ts, fixture-adapter.ts, provider.ts (mock)
  ai/                    provider.ts, mock-provider.ts, service.ts
  worker/outbox-worker.ts  claim (SKIP LOCKED), send with timeout, retry, recoverInterrupted
  scripts/               seed.ts, ingest.ts, test-db.ts, db-check.ts
server/fixtures/         emails/*.json, seed/knowledge-base.json, seed/practice-tickets.json
server/tests/            integration tests (one file per area)
e2e/                     Playwright config and tests/full-flow.spec.ts
compose.yaml             PostgreSQL only
```

## Commands

### Database (PostgreSQL 18 via Docker Compose, run from the repo root)

- `docker compose up -d --wait` / `docker compose down`: start / stop (data stays in volume `helpdesk-pgdata`)
- `docker exec -it helpdesk-postgres psql -U postgres -d helpdesk`: psql shell

### Server (run from `/server`)

Prisma 7.10.1 is pinned (npm's `latest` tag is an 8.0 release candidate). Import the shared client from `src/lib/prisma.ts`.

- `npm run dev` (API, http://localhost:3000), `npm run worker` (outbox worker)
- `npm run typecheck`, `npm run build`
- `npm run prisma:deploy`: apply migrations. `npm run prisma:migrate -- --name <name>` needs an interactive shell; otherwise write the SQL with `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script`, make it data-preserving, and save it as a new migration folder.
- `npm run db:seed`: admin/agent from `ADMIN_*`/`AGENT_*`, KB, practice tickets (idempotent)
- `npm run mail:ingest -- fixtures/emails/<file>.json`: ingest an email fixture
- `npm test`: prepare `helpdesk_test` (refuses non-`_test` DBs) and run the integration tests. `npm run test:integration` runs them without re-preparing.

### Client (run from `/client`, http://localhost:5173)

- `npm run dev`, `npm run build` (needs `npm install` in `/server` first), `npm run lint`

### E2E (run from `/e2e`)

- `npm test`: prepares `helpdesk_test`, starts API (3100), worker and client (5174) with `server/.env.test`, runs Playwright. Reports go to `/reports`.

### Windows note

In Git Bash `npm run` may fail with '"node" is not recognized'; call the tools through node instead (e.g. `node --import tsx src/index.ts`). PowerShell works normally.
