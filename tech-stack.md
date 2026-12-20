# Tech Stack

As implemented in Assignment 2. Versions are in the README.

## Frontend

- React 19 with TypeScript, Vite
- Tailwind CSS 4 and shadcn/ui (Radix) components, right-to-left (Hebrew)
- React Router
- React Hook Form + Zod for forms
- Better Auth React client

## Backend

- Node.js with Express 5 and TypeScript (Node was kept; Bun from the slides was optional)
- Better Auth 1.7: email/password, **database sessions** (cookie cache off), public sign-up disabled
- Zod validation on every endpoint, Origin check (CSRF) on every write
- A separate **outbox worker** process sends approved replies

## Database

- PostgreSQL 18 in Docker (`helpdesk` for development, `helpdesk_test` for tests)

## ORM

- Prisma 7.10.1 with the `@prisma/adapter-pg` driver adapter; schema changes only through migrations

## AI

- `AIProvider` interface (classify, summarize, suggest reply, polish)
- `AI_MODE=mock`: deterministic rule-based provider, output validated, input limit and timeout
- Claude API (Anthropic SDK) is the planned real provider (optional extension, not implemented)

## Email

- Inbound: provider-neutral ingestion service + a fixture adapter (`npm run mail:ingest`)
- Outbound: `MailProvider` interface; `MAIL_MODE=mock` (no network)
- SendGrid or Mailgun is the planned real provider (optional extension, not implemented)

## Testing

- Node's built-in test runner (`node:test`) with tsx for integration tests against `helpdesk_test`
- Playwright (Chromium) for the full browser flow, on separate ports

## Deployment

- Docker Compose for PostgreSQL today; Dockerfiles and HTTPS deployment are planned (see `docs/handoff.md`)
