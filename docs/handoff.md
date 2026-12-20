# Handoff

State on 2026-12-20: Assignment 2 implemented in mock mode; 60 integration tests and 3 browser tests pass.

## Running it

See the README: database in Docker; `npm run dev` (API), `npm run worker`, `npm run dev` in `client/`.
Seed with `npm run db:seed`, ingest email with `npm run mail:ingest -- <fixture>`.

## Where things are

- Ticket rules (transitions, versions): `server/src/services/tickets.ts`
- Ingestion and threading: `server/src/mail/ingest.ts`; fixture adapter `server/src/mail/fixture-adapter.ts`
- Drafts and approval (idempotency): `server/src/services/drafts.ts`
- Worker and recovery: `server/src/worker/outbox-worker.ts`
- AI: interface `server/src/ai/provider.ts`, mock `mock-provider.ts`, validation/timeout `service.ts`
- Permissions: `server/src/middleware/auth.ts`, `origin.ts`; audit in `docs/permissions-audit.md`

## Recovering from worker problems

| Situation | What happens | What to do |
| --- | --- | --- |
| Provider refused (definite failure) | Retried with backoff, `FAILED` after 3 attempts | Fix the cause, then an admin presses "שליחה חוזרת" at `/outbox` |
| Timeout / lost answer | `UNKNOWN`, not resent | Check whether the customer got it (provider logs); only then retry from `/outbox` |
| Worker crashed mid-send | On restart the `SENDING` item becomes `UNKNOWN` | Same as above |
| Worker stopped | Approved replies stay `PENDING` / "ממתינה בתור" | Start `npm run worker`; nothing is lost |

Run a single worker: start-up recovery assumes no other worker is sending at that moment.

## Backup and restore

`pg_dump -Fc` / `pg_restore` commands are in the README. Restore into a new database first and check it
before pointing the server at it. A Git tag holds code only, not the PostgreSQL data or the Docker volume.

## Reproducing from a clean copy

`git clone --branch assignment-2 <repo> review-assignment-2`, then the README setup with a separate
database volume (or another `POSTGRES_DB`) so it does not share data with the development copy.

## Deployment (not done; not required)

- HTTPS in front of the API and client (reverse proxy or the platform's TLS). Better Auth then sets
  `Secure` cookies; `BETTER_AUTH_URL` must be the public https URL.
- Separate environment variables per environment: new `BETTER_AUTH_SECRET`, production `DATABASE_URL`,
  `CLIENT_ORIGIN` = the real client origin (it drives CORS and the CSRF check), real admin credentials
  set once and seeded, `MAIL_MODE`/`AI_MODE` only after real providers are implemented.
- Run `npm run prisma:deploy` (never `migrate dev` or reset) on deploy; run the worker as its own process.
- Dockerfiles for server, worker and client are planned (Phase 8); today only PostgreSQL runs in Docker.

## Open issues

- Real mail provider (SendGrid/Mailgun webhooks and sending) and a real AI model are not implemented.
- Data Grid evidences are captured (`docs/data-grid-evidence.md`, sign-out shot still missing). The clean-clone check is still to be done by hand.
- No UI to reassign tickets; an agent with history cannot be deleted (by design, 409 explains why).
- The dashboard counts include the 4 synthetic tickets that Assignment 1's `db:check` left in the
  development database (tickets are never deleted).
