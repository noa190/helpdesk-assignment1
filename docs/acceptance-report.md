# Acceptance report (Assignment 2)

Run on 2026-12-20, Windows 11, Node 26.13, PostgreSQL 18 in Docker, against the isolated database
`helpdesk_test` (API 3100, client 5174). Mock modes: `MAIL_MODE=mock`, `AI_MODE=mock`.

- Integration: `cd server; npm test` → **60 passed, 0 failed** (`docs/test-results/integration-output.txt`, JUnit `integration-junit.xml`).
- Browser: `cd e2e; npm test` → **3 passed, 0 failed** (`docs/test-results/playwright-output.txt`, JUnit `playwright-junit.xml`, screenshots `docs/screenshots/e2e-*.png`).
- Traces: kept only on failure (`trace: "retain-on-failure"`). The final run had no failure, so no trace file was produced.

| # | Scenario | Required result | Evidence | Result |
| --- | --- | --- | --- | --- |
| 1 | Sign-in, sign-out, sign-up | Admin and agent sign in; sign-out ends the session; public sign-up creates no account | `auth.test.ts` (6 tests: both roles, wrong password, sign-out deletes the Session row and the old cookie gets 401, sign-up → no user, expired/forged session 401, foreign Origin 403); e2e sign-in/sign-out of agent and admin | ✅ |
| 2 | Permissions, read and write | `/api/users` with allowed Origin and valid input: 401 without session, 403 for agent; forged role, invalid session and foreign Origin change nothing | `permissions.test.ts` (9 tests; user table compared before/after); e2e step 11 | ✅ |
| 3 | User management | Admin creates an agent who can sign in; duplicate email, self-delete, last admin refused; history kept | `users.test.ts` (6 tests) + e2e "an admin creates an agent who can then sign in" | ✅ (last admin: reachable only as self-delete, see audit) |
| 4 | Ingestion and practice data | Same email stored once, also in parallel and after restart; the 3 fixtures give the defined counts | `ingest.test.ts` (5 parallel ingests → 1 message, re-run in a new process → `duplicate`); `tickets.test.ts` seed counts (2 OPEN / 1 RESOLVED, 2 general / 1 refund); e2e step 1 | ✅ |
| 5 | List and dashboard | Search, filter, sort, paging; dashboard counts match DB and list; loading/empty/error states | `tickets.test.ts` "search, filter, sort and paging", "dashboard counts match"; e2e dashboard card → filtered list, empty state. Loading/error states are in the code (`States.tsx`) | ✅ (error state checked by code review, not by an automated test) |
| 6 | Statuses and concurrency | open→resolved→open→resolved→closed persists after refresh; open→closed, changing a closed ticket and an old version are rejected | `tickets.test.ts` (6 tests incl. two parallel updates: one 200, one 409); e2e resolve → close → reload | ✅ |
| 7 | Threading | Known reply joins its ticket; different sender is not injected; reply to closed ticket opens a linked new one | `ingest.test.ts` threading (5 tests); e2e step 10 (`parentTicketId` link shown) | ✅ |
| 8 | Draft, approval, worker | No outbox before approval; double approval → one item and one mock result; `sent` only after provider confirmation; unknown not resent | `outbox.test.ts` (9 tests incl. crash recovery and timeout); e2e double click → one outbound message, one line in the mock log, status SENT after the worker | ✅ |
| 9 | AI and sources | Valid category; summary cites existing messages; reply cites existing KB items; no knowledge → clarification; nothing sent without approval | `ai.test.ts` (5 tests); e2e classify → approve, summary, KB-LOGIN-01 | ✅ |
| 10 | Failures and malicious input | AI or mail failure keeps the draft and never shows success; manual work continues; customer text changes no permissions; logs have no secrets | `ai.test.ts` failures (invalid/timeout/error → manual status change still 200), unknown sources, prompt injection, log test; `outbox.test.ts` failed approval keeps draft, FAILED never SENT | ✅ |
| 11 | Full browser flow | Playwright runs the application flow against isolated DB and services with assertions | `e2e/tests/full-flow.spec.ts`, HTML report `reports/playwright-html` | ✅ |
| 12 | Data Grid and reproduction | Four DB evidences match app actions; clean copy can be set up from the README | `docs/data-grid-evidence.md` | ⏳ Data Grid screenshots captured (one sign-out shot still missing); the clean-clone run is still to be done on her machine |

## Tested in mock only

- Mail: the mock provider (no network). Real SendGrid/Mailgun sending and webhooks are not implemented.
- AI: the rule-based mock provider. No real model call is made or tested.

## Not tested / open

- Clean-clone setup from the README on another folder (to be done before submission).
- Data Grid evidences (manual, by design).
- Loading and error states of each page are implemented but not asserted by an automated test.
- Several workers at once: claiming uses `FOR UPDATE SKIP LOCKED`, but crash recovery at start-up assumes a single worker.
