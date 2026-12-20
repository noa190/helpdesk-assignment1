# API contract

Base URL: `http://localhost:3000` (tests: `http://localhost:3100`). JSON in and out.

## Conventions

- **Auth:** Better Auth database session. The browser sends the `better-auth.session_token` cookie
  (`credentials: "include"`). Every `/api/*` route except `/api/health` and `/api/auth/*` returns
  `401 {"error","code":"unauthenticated"}` without a valid session (missing, forged, expired or signed out).
- **Roles:** `ADMIN` and `AGENT`. The role is read from the `User` row of the session, never from the request.
  Admin-only routes return `403 {"code":"forbidden"}` to agents.
- **Origin / CSRF:** every `POST`, `PUT`, `PATCH`, `DELETE` under `/api` (auth routes included) must carry an
  `Origin` header listed in `CLIENT_ORIGIN`; otherwise `403 {"code":"bad_origin"}`. Request bodies must be
  `application/json` (`415` otherwise).
- **Validation:** Zod schemas; unknown fields are rejected where marked *strict*.
  `400 {"error":"Invalid input","code":"bad_request","details":[{path,message}]}`.
- **Errors:** always `{"error": string, "code": string, "details"?: unknown}`.
  `404 not_found`, `409` conflicts (codes below), `422 invalid_transition`, `500 internal`.
- **Versions:** tickets and drafts carry `version`. Updates send the version they were based on;
  an older version gets `409 stale_version` and nothing is overwritten.
- Every response has an `X-Request-Id` header (also in the server log line).

## Auth (Better Auth)

| Method | Path | Body | Result |
| --- | --- | --- | --- |
| POST | `/api/auth/sign-in/email` | `{email, password}` | 200 + session cookie; 401 wrong credentials |
| POST | `/api/auth/sign-out` | `{}` | 200; the Session row is deleted |
| GET | `/api/auth/get-session` | | session + user, or `null` |
| POST | `/api/auth/sign-up/email` | | disabled: 404, no account created |
| POST | `/api/auth/update-user`, `/delete-user`, `/change-email` | | disabled (404) |

## Session and config

| Method | Path | Who | Result |
| --- | --- | --- | --- |
| GET | `/api/health` | anyone | `{status:"ok", message, time}` |
| GET | `/api/me` | signed in | `{user:{id,email,name,role}}` |
| GET | `/api/config` | signed in | `{aiMode:"mock", mailMode:"mock"}` (the UI labels mock modes) |
| POST | `/api/db-check` | signed in | Assignment 1 round-trip; rolled back, writes nothing |

## Dashboard and tickets (admin and agent)

| Method | Path | Input | Result |
| --- | --- | --- | --- |
| GET | `/api/dashboard` | | `{total, byStatus:{OPEN,RESOLVED,CLOSED}, byCategory:{GENERAL_QUESTION,TECHNICAL_QUESTION,REFUND_REQUEST}, recentOpen:[5 newest OPEN]}` |
| GET | `/api/tickets` | query `status?`, `category?`, `q?` (subject or customer email, max 200), `sort=updated_desc\|updated_asc`, `page>=1`, `pageSize 1..50` (default 20) | `{items:[{id,subject,customerEmail,customerName,status,category,version,parentTicketId,createdAt,updatedAt,messageCount}], total, page, pageSize, totalPages}` |
| GET | `/api/tickets/:id` | | ticket with `messages` (chronological, plain text body, outbox status), `auditEvents` (with actor), `draft` (current or null), `parentTicket`, `followUps` |
| PATCH | `/api/tickets/:id/status` | strict `{status, version}` | 200 updated ticket. Allowed: OPEN→RESOLVED, RESOLVED→OPEN, RESOLVED→CLOSED. `422 invalid_transition`, `409 ticket_closed`, `409 stale_version` |
| PATCH | `/api/tickets/:id/category` | strict `{category, version, source?: "manual"\|"ai_suggestion"}` | 200 updated ticket; `CATEGORY_CHANGED` audit event with the source. `409 ticket_closed`, `409 stale_version` |

There is no delete endpoint for tickets or their history.

## Drafts and sending (admin and agent)

| Method | Path | Input | Result |
| --- | --- | --- | --- |
| PUT | `/api/tickets/:id/draft` | strict `{body (max 20000), version?}` | 200 draft `{id, body, version, status:"DRAFT"}`. Creates the ticket's draft or updates it. Sends nothing. `409 ticket_closed`, `409 stale_version` |
| POST | `/api/drafts/:id/approve` | strict `{idempotencyKey (8..200), version, body}` | `201 {replayed:false, outbox, messageId}`: outbound `Message` (QUEUED) + one `Outbox` row in one transaction; recipient = ticket's customer. Same key again: `200 {replayed:true, ...}` (no new rows). Same key, different content: `409 idempotency_key_reused`. Already approved with another key: `409 draft_already_approved`. Draft changed since review: `409 stale_version` |

## AI (admin and agent, mock mode)

None of these change a ticket or send anything. Failures: `502 ai_invalid_output`, `504 ai_timeout`,
`503 ai_unavailable`; manual handling keeps working.

| Method | Path | Result |
| --- | --- | --- |
| POST | `/api/tickets/:id/ai/classify` | `{category, reason, mode}` (category is one of the three) |
| POST | `/api/tickets/:id/ai/summary` | `{problem, actionsTaken[], missingInfo[], sourceMessageIds[], mode}`; every id is a message of this ticket |
| POST | `/api/tickets/:id/ai/suggest-reply` | `{type:"answer"\|"clarification", body, sources:[{key,version,title}], mode}`; sources exist in the knowledge base and were given to the provider; no match → `clarification` with no sources |
| POST | `/api/ai/polish` | strict `{text}` → `{body, mode}`; every number, email and URL of the input is kept (else 502). `400` if longer than `AI_MAX_INPUT_CHARS` |

## Admin only

| Method | Path | Input | Result |
| --- | --- | --- | --- |
| GET | `/api/users` | | `{users:[{id,name,email,role,createdAt,updatedAt}]}` (no passwords) |
| POST | `/api/users` | strict `{name, email, password (8..128)}` (a `role` field → 400) | `201 {user}` role AGENT; user + credential account in one transaction. `409 email_taken`, nothing written |
| PATCH | `/api/users/:id` | strict `{name?, email?}` | `200 {user}`; `409 email_taken` |
| DELETE | `/api/users/:id` | | `200 {deleted:true, revokedSessions}`; sessions deleted at once. `409 cannot_delete_self`, `409 last_admin`, `409 user_has_history` (details: counts of messages, drafts, audit events, assigned tickets) |
| GET | `/api/outbox/problems` | | `{items:[{id,status:"FAILED"\|"UNKNOWN",attempts,lastError,message:{id,ticketId,toEmail,subject}}]}` |
| POST | `/api/outbox/:id/retry` | | 200 item back to `PENDING` (explicit admin decision); `409 not_retryable` |

## Inbound email (no HTTP endpoint in the mock track)

`npm run mail:ingest -- <fixture.json>` → `ingestInbound()`:
`{result:"created", ticketId, messageId, parentTicketId, reason}` |
`{result:"appended", ticketId, messageId}` | `{result:"duplicate", ticketId, messageId}`.
A real provider webhook would call the same service through its own adapter.
