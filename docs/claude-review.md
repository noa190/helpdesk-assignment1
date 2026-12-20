# Reviewing the coding agent's work (Assignment 2)

Two examples from this assignment where Claude Code's output was checked before it was accepted.
Before submitting, read both, re-run the checks yourself, and make sure you can explain them.

## 1. Data: the generated migration would have dropped data

**What was proposed.** After the schema was extended (ticket `version`, required `category`, message
`provider`/`status`, renamed `emailMessageId` → `externalMessageId`, knowledge-base `key`), Prisma's
generated SQL (`prisma migrate diff`) did this:

- `ALTER TABLE "Message" DROP COLUMN "emailMessageId", ADD COLUMN "externalMessageId" TEXT` (a rename
  expressed as drop + add: every stored Message-ID would be lost);
- `ADD COLUMN "provider" TEXT NOT NULL` and `"status" ... NOT NULL` with no default (fails on existing rows);
- `ALTER COLUMN "category" SET NOT NULL` on `Ticket` (Prisma itself warned: 4 existing NULL values).

`prisma migrate dev` also stopped on these warnings and, in a non-interactive shell, could not continue.

**What was checked.** Counted the rows in the development database (4 tickets with `category` NULL,
0 messages, 0 articles) and took a `pg_dump` backup first (`backups/helpdesk-before-assignment2.dump`).
The brief forbids resetting the development database.

**What was changed.** The migration (`20261220170000_assignment2_tickets_outbox`) was rewritten by hand:
`RENAME COLUMN` for the Message-ID; new required columns are added nullable, back-filled
(`provider = 'legacy'`, status by direction, `updatedAt = createdAt`, `key = 'KB-LEGACY-' || id`,
`category = 'GENERAL_QUESTION'`), then set `NOT NULL`. Afterwards `prisma migrate diff` against the
schema printed "This is an empty migration", and the 4 old tickets were still there.

**Why.** An empty table today does not make a destructive migration safe; the same SQL runs on every
other copy of the database.

## 2. Tests: making sure the browser test cannot hit the development services

**What was proposed.** A Playwright config with `webServer` entries for the API, the worker and the
client, and a `globalSetup` that prepares `helpdesk_test`.

**What was checked.** The Playwright docs state that top-level web servers start **before** `globalSetup`,
so the API and worker would already be connected while the test database was dropped and migrated.
The first run also failed with Vite's "Found another Vite dev process for this project at
http://localhost:5173" because the development client was running; the test must not silently reuse it.

**What was changed.**
- Database preparation moved out of `globalSetup` into the npm script (`test-db.ts` runs first, then
  `playwright test`). `test-db.ts` refuses any database whose name does not end in `_test`.
- All three services use test ports (3100, 5174), `server/.env.test`, and `reuseExistingServer: false`,
  so a busy port fails the run instead of testing another service. The client gets `--bypass-lock` (the
  lock is Vite's single-dev-process check, not a port) and `VITE_API_URL=http://localhost:3100`.
- The worker is considered started only when it logs `"database":"helpdesk_test"`.

**Why.** A test that passes against the development services proves nothing about the isolated setup,
and a reset against the development database would destroy real data.

## A suggestion that was checked and kept

The double-approval protection uses both a unique `Outbox.idempotencyKey` and a row lock on the draft
(`SELECT ... FOR UPDATE`). It was checked by firing two approvals with the same key in parallel
(`outbox.test.ts`): one `201`, one `200 replayed`, one outbox row, one line in the mock mail log. The
e2e test does the same with a real double click.
