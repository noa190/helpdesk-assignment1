# Permissions audit

Scope: who can read and change what, on the server and in the UI. Each finding lists the check,
what was found, the fix and the re-test (automated test that now covers it).
Tests live in `server/tests/` and `e2e/tests/`; the last run is in `docs/test-results/`.

## Matrix

| Action | Admin | Agent | Not signed in | Enforced by |
| --- | --- | --- | --- | --- |
| View and handle tickets, drafts, AI | allowed | allowed | 401 | `requireAuth` on all of `/api` (except health, auth) |
| User management `/api/users*` | allowed | 403 | 401 | `requireAdmin` (role from the session's `User` row) |
| Outbox failures `/api/outbox*` | allowed | 403 | 401 | `requireAdmin` |
| Public sign-up | blocked | blocked | blocked | `disableSignUp` + `disabledPaths` (404) |
| Users screen `/users`, `/outbox` | shown | redirected to `/`, link hidden | redirected to `/login` | `RequireAdmin`, `RequireAuth` (UI only) |

## Findings

| # | Area | Finding | Fix | Re-test |
| --- | --- | --- | --- | --- |
| P1 | Admin API | Assignment 1 had only a UI guard (`RequireAdmin`) and no `requireAdmin` middleware, so any signed-in user could have called a future `/api/users`. | `requireAdmin` middleware on `/api/users` and `/api/outbox`, applied before every handler (read and write). | `permissions.test.ts` "an agent gets 403 and nothing changes" (GET/POST/PATCH/DELETE), e2e step 11 (`/api/users` → 403 for agent, 401 after sign-out). |
| P2 | CSRF | Cookies are `SameSite=Lax`, but write routes of the app API had no Origin check. | `requireTrustedOrigin` for every write under `/api` (auth included): Origin must be in `CLIENT_ORIGIN`; missing Origin is refused. JSON-only bodies (`415`). | "a foreign or missing Origin is refused even for an admin" (no user created), "sign-in from a foreign origin is refused". |
| P3 | Role injection | A client could send `role: "ADMIN"` when creating a user or through Better Auth's `update-user`. | Strict Zod schemas (unknown fields → 400); role set to `AGENT` in the server; `role` is a Better Auth field with `input:false`; `/update-user`, `/delete-user`, `/change-email` disabled. | "a forged role field gives no admin rights" (agent 403, admin 400, role unchanged). |
| P4 | Revocation | With a cookie cache, a deleted user or a signed-out session could stay valid until the cache expired. | `session.cookieCache.enabled = false`; deleting a user deletes its sessions in the same transaction. | "sign-out deletes the database session", "deleting an agent revokes their sessions at once", "an expired or forged session is 401". |
| P5 | Deletion | Deleting a user could lose ticket history (old FK was `SET NULL`), or remove the last admin. | FKs from history to users are `RESTRICT`; delete refuses self, last admin and users with history (409 with counts). | "self-deletion and deleting the last admin are refused", "an agent with ticket history cannot be deleted and the history is kept". |
| P6 | Partial accounts | Creating a user and its credential account in two calls could leave a user who cannot sign in. | One transaction; duplicate email rolls back everything. | "a duplicate email is 409 and leaves no partial records", "an admin creates an agent who can sign in at once". |
| P7 | Email injection | A stranger could reply with a known `In-Reply-To` and add messages to someone's ticket. | Threading requires a known Message-ID **and** the ticket's customer address; otherwise a separate ticket. | "a different sender cannot inject into the conversation", e2e spoof fixture available. |
| P8 | AI / prompt injection | Customer text could try to make the AI change roles or send email. | Providers have no tools; outputs are validated data; AI routes never write tickets, users or the outbox; category change needs an agent's PATCH. | "instructions inside a customer message change no roles or data". |
| P9 | Logs | Logs could leak cookies, passwords or message bodies. | One JSON line per request with ids, path (no query), status, duration, user, ticket, action. No bodies or headers. | "request logs carry ids and timing but no secrets or bodies". |
| P10 | Test isolation | Tests could reset the development database. | `test-db.ts` refuses databases not ending in `_test`; test helpers assert it; test services use other ports and `reuseExistingServer:false`. | Code review of the guard (it runs before any connection). Not run against the dev database on purpose. Every test file also asserts `databaseName()` ends in `_test` before it starts. |

## Notes and limits

- "Last admin" is checked in the service, but through the API it is reached only as self-deletion
  (an admin can only delete another admin while two exist). It stays as a guard for future role changes.
- There is no rate limiting on sign-in beyond Better Auth's defaults.
- Retrying an `UNKNOWN` outbox item is allowed for admins after a warning, because only a person can decide
  whether the customer already got the email.
