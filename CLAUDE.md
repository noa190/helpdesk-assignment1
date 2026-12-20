# CLAUDE.md

This file gives Claude Code guidance for working in this repository.

## Project

An AI-powered ticket management system for support emails. Incoming emails become tickets. Claude classifies each ticket, summarizes it and suggests replies using a knowledge base. Agents manage tickets through a web dashboard.

Phase 1 (project setup) is done: a React client, an Express server and PostgreSQL in Docker connected through Prisma. The source-of-truth documents are:

- `project-scope.md`: the problem, features, statuses, categories and roles
- `tech-stack.md`: the chosen technologies
- `implementation-plan.md`: the phased task checklist. Tick items (`- [x]`) as they are completed.

Read the relevant doc before starting a phase. Work through the phases in order unless told otherwise.

## Tech Stack

- **Frontend**: React + TypeScript, Tailwind CSS, shadcn/ui, React Hook Form + Zod, React Router (`/client`)
- **Backend**: Node.js + Express + TypeScript (`/server`)
- **Database**: PostgreSQL via Prisma ORM
- **Auth**: Better Auth 1.7 (email/password), sessions stored in the database (not JWT)
- **AI**: Claude API (Anthropic SDK), called only from the server
- **Email**: SendGrid or Mailgun for inbound webhooks and outbound replies (not yet chosen)
- **Deployment**: Docker + Docker Compose

## Domain Rules

- Ticket statuses: `Open`, `Resolved`, `Closed`
- Ticket categories: `General Question`, `Technical Question`, `Refund Request`
- Roles:
  - **Admin**: seeded at deployment. Manages agent users.
  - **Agent**: created by an admin. Views and manages tickets.
- User management endpoints and pages are admin-only. Enforce this on the server, not just in the UI.
- Email replies must thread onto the existing ticket instead of creating a new one.

## Conventions

- Monorepo layout: `/client` and `/server`, each with its own `package.json`.
- Use TypeScript everywhere and avoid `any`.
- Keep secrets (DB URL, Anthropic API key, email provider key, session secret) in `.env` files. Never commit them. Provide a `.env.example` file.
- Validate input and return consistent error responses on every endpoint.
- Frontend pages need loading and error states.
- Build UI from the shadcn/ui components in `client/src/components/ui`. `@/` is an alias for `client/src/`.
- Build forms with React Hook Form and a Zod schema (see `LoginPage.tsx`).
- Put admin-only pages under `RequireAdmin` in `client/src/main.tsx`. It only guards the UI, so their API endpoints need a server-side role check too (no `requireAdmin` middleware exists yet).

## Project Structure

```
client/          React + TypeScript (Vite), Tailwind CSS v4, React Router
  src/main.tsx         router setup: /login public; /, /db-check wrapped in RequireAuth; /users also in RequireAdmin
  src/api.ts           fetch helper, server URL from VITE_API_URL (default http://localhost:3000)
  src/lib/auth-client.ts  Better Auth React client (useSession, signIn, signOut; user.role typed from the server config via `inferAdditionalFields<typeof auth>()`)
  src/components/      Layout (nav with admin-only Users link, user name/role, sign out), RequireAuth (redirects to /login), RequireAdmin (non-admins go to /)
  src/components/ui/   shadcn/ui components (config in components.json)
  src/pages/LoginPage.tsx  email/password form (React Hook Form + Zod, shadcn/ui), returns to the page that redirected
  src/pages/           HomePage (calls GET /api/health), DbCheckPage (calls POST /api/db-check), UsersPage (admin only, heading only so far)
server/          Express 5 + TypeScript (ESM, NodeNext)
  src/index.ts         Express app and routes
  src/lib/prisma.ts    shared Prisma Client (import from here)
  src/lib/auth.ts      Better Auth config (Prisma adapter, serial Int IDs, sign-up disabled, user.role)
  src/lib/require-auth.ts  requireAuth middleware: 401 or res.locals.auth = { user, session }
  src/scripts/seed-admin.ts  creates the admin from ADMIN_* env vars (idempotent)
  src/lib/db-roundtrip.ts  writes and reads back a synthetic ticket
  src/scripts/db-check.ts  CLI for the same check
  prisma/schema.prisma, prisma/migrations/
compose.yaml     PostgreSQL only
```

## Commands

### Database (PostgreSQL 18 via Docker Compose, run from the repo root)

- `cp .env.example .env`: first time only, then set the password
- `docker compose up -d --wait`: start the database (container `helpdesk-postgres`, port 5432, volume `helpdesk-pgdata`, database `helpdesk`)
- `docker compose down`: stop it (data is kept in the volume)
- `docker exec -it helpdesk-postgres psql -U postgres -d helpdesk`: open a psql shell

Credentials come from the root `.env` (see `.env.example`). The server reads `DATABASE_URL` from `server/.env` (see `server/.env.example`).

### Server (run from `/server`, http://localhost:3000)

Prisma 7.10.1 (pinned; npm's `latest` tag is an 8.0 release candidate). Config is in `server/prisma.config.ts`, schema in `server/prisma/schema.prisma`. The client is generated to `server/src/generated/prisma` (gitignored) and connects through the `@prisma/adapter-pg` driver adapter. Import the shared client from `src/lib/prisma.ts`.

- `npm install`: install deps (also runs `prisma generate`, works without `.env`)
- `npm run dev`: start Express with reload (tsx watch)
- `npm run build` / `npm start`: compile to `dist/` and run it
- `npm run typecheck`: TypeScript type check
- `npm run db:check`: write and read back a synthetic ticket through Prisma
- `npm run db:seed`: create the admin user from `ADMIN_EMAIL` / `ADMIN_PASSWORD` / `ADMIN_NAME`
- `npm run prisma:deploy`: apply existing migrations (clean setup)
- `npm run prisma:migrate -- --name <name>`: create and apply a migration after editing the schema
- `npm run prisma:generate`: regenerate the client
- `npm run prisma:studio`: browse the database

Endpoints: `GET /api/health`, `POST /api/db-check`, `GET /api/me` (requires auth).

Auth (Better Auth, mounted at `/api/auth/*splat` before `express.json()`): `POST /api/auth/sign-in/email` `{email, password}` sets the `better-auth.session_token` cookie, `POST /api/auth/sign-out`, `GET /api/auth/get-session`. Public sign-up is disabled (`disableSignUp`); users are created server-side via `auth.$context` internalAdapter (see the seed script). There is no command or endpoint for creating agents yet. The User/Session/Account/Verification models follow Better Auth's schema; after changing auth config, compare with `npx auth@1.7.29 generate` output. Better Auth returns user IDs as strings (`"1"`) even though the column is Int. The client must send requests with `credentials: "include"`. Unknown routes return `404 {"error": "Not found"}`, errors return `500 {"error": ...}`.

### Client (run from `/client`, http://localhost:5173)

- `npm install`
- `npm run dev`: Vite dev server
- `npm run build`: type check and production build. Needs `npm install` in `/server` first: `auth-client.ts` imports the server's auth type
- `npm run lint`: oxlint
