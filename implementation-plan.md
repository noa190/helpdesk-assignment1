# Implementation Plan

## Phase 1: Project Setup

- [x] Initialize monorepo structure (`/client`, `/server`)
- [x] Set up Express server with TypeScript
- [x] Set up React app with TypeScript
- [x] Set up PostgreSQL database

## Phase 2: Authentication

- [x] Create login page
- [x] Implement login API endpoint
- [x] Implement session-based authentication middleware
- [x] Implement logout API endpoint
- [x] Add route protection on the frontend (redirect to login if unauthenticated)

## Phase 3: User Management

- [x] Create user management page (admin only)
- [x] Implement create agent API endpoint
- [x] Implement list users API endpoint
- [x] Implement edit user API endpoint
- [x] Implement delete user API endpoint
- [x] Add role-based access control (admin vs agent)

## Phase 4: Ticket CRUD

- [x] Implement create ticket API endpoint
- [x] Implement list tickets API endpoint (with filtering by status and category, sorting)
- [x] Implement get ticket API endpoint
- [x] Implement update ticket API endpoint (change status and category with versions; assigning agents is not in the UI)
- [x] Create ticket list page with filtering and sorting
- [x] Create ticket detail page

## Phase 5: AI Features

- [x] Set up the AI provider interface (`AI_MODE=mock`; a real Claude API provider is an optional extension)
- [x] Implement auto-classification endpoint (categorize incoming tickets)
- [x] Implement AI summary endpoint (generate ticket summary)
- [x] Implement AI suggested reply endpoint
- [x] Build knowledge base structure and seed with initial content
- [x] Integrate AI features into ticket detail page UI

## Phase 6: Email Integration

- [x] Set up the email provider interface (`MAIL_MODE=mock`; SendGrid/Mailgun is an optional extension)
- [x] Implement inbound email ingestion to create tickets (fixture adapter; a provider webhook adapter is an optional extension)
- [x] Implement outbound email sending when an agent replies (drafts, approval, outbox, worker)
- [x] Handle email threading (replies linked to existing tickets)

## Phase 7: Dashboard

- [x] Create dashboard page with ticket overview stats (open, resolved, closed counts)
- [x] Add tickets by category breakdown
- [x] Add recent tickets list
- [x] Add quick filters to navigate to filtered ticket list

## Phase 8: Polish & Deployment

- [x] Add input validation and error handling across all endpoints
- [x] Add loading states and error states on the frontend
- [ ] Write Dockerfile for server and client
- [ ] Set up Docker Compose for local development
- [ ] Write deployment configuration

## Assignment 2 additions

- [x] Tag Assignment 1 (`assignment-1`) and back up the development database before migrating
- [x] Data-preserving migration: ticket version and parent link, message provider/status, AuditEvent, Draft, Outbox, KB keys
- [x] Origin/CSRF check on write requests; database sessions with the cookie cache off
- [x] Seed: admin and test agent from env, knowledge base, three practice tickets (idempotent)
- [x] Drafts, idempotent approval, outbox worker with retry, unknown results and crash recovery
- [x] Admin view of failed / unknown outbox items
- [x] Test database `helpdesk_test`, integration tests, Playwright full-flow test
- [x] Docs: API contract, permissions audit, acceptance report, Data Grid guide, handoff, agent review
- [ ] Data Grid evidences and clean-clone check (manual, by the student)
- [ ] Tag `assignment-2` after the final commit
