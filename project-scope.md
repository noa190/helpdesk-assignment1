# AI-Powered Ticket Management System

## Problem

We receive hundreds of support emails daily. Our agents manually read, classify, and respond to each ticket — which is slow and leads to impersonal, canned responses.

## Solution

Build a ticket management system that uses AI to automatically classify, respond to, and route support tickets — delivering faster, more personalized responses to students while freeing up agents for complex issues.

## Features

- Receive support emails and create tickets
- Auto-generate human-friendly responses using a knowledge base
- Ticket list with filtering and sorting
- Ticket detail view
- AI-powered ticket classification 
- AI summaries
- AI-suggested replies
- User management (admin only)
- Dashboard to view and manage all tickets

## Ticket Statuses

- Open
- Resolved
- Closed

## Ticket Categories

- General Question
- Technical Question
- Refund Request

## User Roles

- **Admin**: Deployed with the system. Can create and manage agents.
- **Agent**: Created by admin. Can view and manage tickets.

## Decisions made in Assignment 2

- **Customers** never get an account. They write by email; every admin and agent sees and handles every ticket.
- **Status rules:** Open → Resolved, Resolved → Open, Resolved → Closed. Closed is final. Every change
  bumps the ticket's `version`; an update based on an older version is rejected (409).
- **New email** creates an Open ticket in the default category *General Question*.
- **Threading:** a reply joins its ticket only by a known Message-ID **and** the customer's address.
  A reply to a closed ticket opens a new ticket linked by `parentTicketId`. Tickets and their history are never deleted.
- **Replies** are drafts until an agent reviews the recipient and text and approves. Approval queues one
  email; a separate worker sends it. "Sent" is shown only after the provider confirms.
- **AI** only suggests (category with reason, summary citing messages, reply citing knowledge-base
  articles, wording polish). An agent approves every change. Without matching knowledge it asks the customer for details.
- **Mock track:** email and AI run in mock mode, labelled in the UI. Real providers are optional extensions.
- **Admins** also see outbox items that failed or whose result is unknown, and decide whether to resend.
- **UI language:** Hebrew, right-to-left.
