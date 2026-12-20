# Data Grid evidence

Each evidence: environment, the action done **in the app or API** (never by typing into the table),
record ids, expected vs actual. Refresh the Data Grid after each action. Hide password hashes, tokens and
cookies (hide the `Account.password` and `Session.token` columns, or crop them).

Connection: PostgreSQL `localhost:5432`, user `postgres`, password from `.env`.
Name the connections **DEV (helpdesk)** and **TEST (helpdesk_test)** so every screenshot shows the environment.

Status: ⏳ to be captured by the student. Fill in the ids and attach the screenshots
(`docs/screenshots/datagrid-1-before.png`, `...-after.png`, etc.).

## 1. User, Account, Session, Verification

- Environment: DEV.
- Action: sign in as the test agent at http://localhost:5173/login, then sign out.
- Show: tables `User`, `Account`, `Session`, `Verification` (schema visible even though `Verification` is empty).
- Expected: `Account.userId` = `User.id`, `providerId = credential`. After sign-in a new `Session` row for that user
  with a future `expiresAt`; after sign-out that row is gone.

```sql
SELECT u.id, u.email, u.role, a.id AS account_id, a."providerId" FROM "User" u JOIN "Account" a ON a."userId" = u.id;
SELECT id, "userId", "expiresAt", "createdAt" FROM "Session" ORDER BY id DESC;  -- do not show "token"
```

| Record ids | Expected | Actual |
| --- | --- | --- |
| User _, Account _, Session _ | session exists after sign-in, gone after sign-out | |

## 2. Ticket, Message, AuditEvent

- Environment: DEV.
- Action: `npm run mail:ingest -- fixtures/emails/course-login-001.json`, then in the UI mark the ticket "טופלה".
- Expected: one `Ticket` (OPEN, version 1) with one `Message` (INBOUND) and one `AuditEvent` TICKET_CREATED (SYSTEM).
  After the status change: status RESOLVED, `version` 2, a new STATUS_CHANGED event with the agent as actor.

```sql
SELECT id, status, category, version, "parentTicketId", "updatedAt" FROM "Ticket" ORDER BY id DESC LIMIT 5;
SELECT id, "ticketId", direction, status, provider, "externalMessageId" FROM "Message" ORDER BY id DESC LIMIT 5;
SELECT id, "ticketId", action, "actorType", "actorId", details, "createdAt" FROM "AuditEvent" ORDER BY id DESC LIMIT 10;
```

| Record ids | Expected | Actual |
| --- | --- | --- |
| Ticket _, Message _, AuditEvent _ / _ | as above | |

## 3. Uniqueness and the link to a previous ticket

- Environment: DEV.
- Action: run the same ingest command again (prints `"result":"duplicate"`). Close the ticket in the UI
  (טופלה → סגירה), then `npm run mail:ingest -- fixtures/emails/course-login-001-reply.json`.
- Expected: message count for `<course-login-001@customers.example>` stays 1. A new OPEN ticket whose
  `parentTicketId` is the closed ticket's id.

```sql
SELECT count(*) FROM "Message" WHERE "externalMessageId" = '<course-login-001@customers.example>';
SELECT id, status, "parentTicketId" FROM "Ticket" WHERE "customerEmail" = 'student.demo@customers.example' ORDER BY id;
```

| Record ids | Expected | Actual |
| --- | --- | --- |
| Ticket _ (closed), Ticket _ (new) | count 1; new.parentTicketId = closed id | |

## 4. Draft, Outbox and the outbound message

- Environment: DEV, with `npm run worker` running.
- Action: open a ticket, "הצעת תשובה (AI)" → "העברה לטיוטה" → "שמירת טיוטה" (screenshot 1);
  "תצוגה מקדימה ואישור שליחה" → "אישור ושליחה" (screenshot 2, take it fast or stop the worker first);
  wait for "נשלחה" (screenshot 3).
- Expected: before approval a `Draft` (DRAFT) and no `Outbox` row; after approval exactly one `Outbox` row
  (PENDING) and one OUTBOUND `Message` (QUEUED); after the worker: `Outbox.status = SENT`, `providerMessageId`
  set, the message `SENT` with the same id in `externalMessageId`.

```sql
SELECT id, "ticketId", status, version, "messageId", "approvedAt" FROM "Draft" ORDER BY id DESC LIMIT 3;
SELECT id, "messageId", status, attempts, "providerMessageId", "sentAt" FROM "Outbox" ORDER BY id DESC LIMIT 3;
SELECT id, "ticketId", direction, status, "externalMessageId" FROM "Message" WHERE direction = 'OUTBOUND' ORDER BY id DESC LIMIT 3;
```

| Record ids | Expected | Actual |
| --- | --- | --- |
| Draft _, Outbox _, Message _ | 0 → 1 outbox row; SENT + provider id after worker | |

Reference: the automated e2e run produced the same chain in TEST (ticket 4: inbound message 4,
outbound message 5 `SENT` with `<mock-1.1@mock.helpdesk.local>`, follow-up ticket 5 with `parentTicketId` 4).
