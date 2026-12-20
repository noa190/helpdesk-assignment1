import { expect, test } from '@playwright/test'
import { ingestFixture, mockMailLines, shot, signIn, signOut, testEnv } from './support.ts'

const env = testEnv()
const API = 'http://localhost:3100'

test('full support flow: ingest, AI, draft, approve, worker, close, follow-up, roles', async ({ page }) => {
  // 1. Ingest the practice email twice: stored once.
  const first = ingestFixture('course-login-001')
  expect(first.result).toBe('created')
  const again = ingestFixture('course-login-001')
  expect(again.result).toBe('duplicate')
  expect(again.ticketId).toBe(first.ticketId)
  const ticketId = first.ticketId

  // 2. Sign in as the agent; the mock modes are labelled.
  await signIn(page, env.AGENT_EMAIL as string, env.AGENT_PASSWORD as string)
  await expect(page.getByTestId('mock-banner')).toContainText('AI במצב הדגמה (mock)')
  await expect(page.getByTestId('mock-banner')).toContainText('דוא״ל במצב הדגמה (mock)')
  await expect(page.getByRole('link', { name: 'משתמשים' })).toHaveCount(0)

  // 3. Find the ticket from the list (search), open it: one message.
  await page.getByRole('link', { name: 'פניות', exact: true }).click()
  await page.getByLabel('חיפוש בנושא או בכתובת הפונה').fill('student.demo')
  await page.getByRole('button', { name: 'חיפוש' }).click()
  await expect(page).toHaveURL(/q=student\.demo/)
  await expect(page.getByTestId('ticket-row')).toHaveCount(1)
  await page.getByRole('link', { name: 'לא מצליחה להתחבר למערכת' }).click()
  await expect(page).toHaveURL(new RegExp(`/tickets/${ticketId}$`))
  await expect(page.getByTestId('message')).toHaveCount(1)
  await expect(page.getByTestId('status-badge')).toHaveAttribute('data-status', 'OPEN')
  await expect(page.getByTestId('category-badge')).toHaveAttribute('data-category', 'GENERAL_QUESTION')

  // 4. AI classification suggests "technical question"; the agent approves it.
  await page.getByRole('button', { name: 'הצעת קטגוריה' }).click()
  await expect(page.getByTestId('ai-classification')).toHaveAttribute('data-category', 'TECHNICAL_QUESTION')
  await page.getByRole('button', { name: 'אישור הקטגוריה המוצעת' }).click()
  await expect(page.getByTestId('category-badge')).toHaveAttribute('data-category', 'TECHNICAL_QUESTION')
  await expect(page.getByTestId('audit-log')).toContainText('לפי הצעת AI שאושרה')

  // 5. Summary pointing to the message it is based on.
  await page.getByRole('button', { name: 'סיכום הפנייה' }).click()
  const summary = page.getByTestId('ai-summary')
  await expect(summary).toContainText('הבעיה:')
  await expect(summary.getByRole('link')).toHaveCount(1)

  // 6. Suggested reply with source KB-LOGIN-01; move to draft, edit, save.
  await page.getByRole('button', { name: 'הצעת תשובה (AI)' }).click()
  await expect(page.getByTestId('ai-suggestion')).toHaveAttribute('data-type', 'answer')
  await expect(page.getByTestId('ai-sources')).toContainText('KB-LOGIN-01')
  await page.getByRole('button', { name: 'העברה לטיוטה' }).click()
  const editor = page.getByLabel('תוכן התשובה')
  await expect(editor).toContainText('KB-LOGIN-01')
  await editor.fill(`${await editor.inputValue()}\nנבדק ונערך על ידי הנציג.`)
  await page.getByRole('button', { name: 'שמירת טיוטה' }).click()
  await expect(page.getByText('הטיוטה נשמרה. דבר לא נשלח.')).toBeVisible()
  await shot(page, '01-ticket-with-draft')

  // Saving a draft queues nothing.
  const beforeApprove = await page.request.get(`${API}/api/tickets/${ticketId}`)
  expect((await beforeApprove.json()).messages).toHaveLength(1)

  // 7. Review (recipient comes from the ticket) and approve with a double click.
  await page.getByRole('button', { name: 'תצוגה מקדימה ואישור שליחה' }).click()
  await expect(page.getByTestId('review-to')).toHaveText('student.demo@customers.example')
  await page.getByRole('button', { name: 'אישור ושליחה' }).dblclick()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  // 8. The worker sends it: "sent" only after the mock provider confirms.
  const outbound = page.locator('[data-testid="message"][data-direction="OUTBOUND"]')
  await expect(outbound).toHaveCount(1)
  await expect(outbound).toHaveAttribute('data-status', 'SENT', { timeout: 20_000 })
  await expect(outbound.getByTestId('message-status')).toHaveText('נשלחה (אושרה ע״י הספק)')
  const detail = await (await page.request.get(`${API}/api/tickets/${ticketId}`)).json()
  const sent = detail.messages.filter((m: { direction: string }) => m.direction === 'OUTBOUND')
  expect(sent).toHaveLength(1)
  const outboxId = sent[0].outbox.id as number
  const results = mockMailLines(env.MOCK_MAIL_LOG as string).filter((l) => l.outboxId === outboxId)
  expect(results).toHaveLength(1)
  expect(sent[0].externalMessageId).toBe(results[0]?.providerMessageId)

  // 9. Resolve, close, reload: closed stays closed and offers no actions.
  await page.getByRole('button', { name: 'סימון כטופלה' }).click()
  await expect(page.getByTestId('status-badge')).toHaveAttribute('data-status', 'RESOLVED')
  await page.getByRole('button', { name: 'סגירת הפנייה' }).click()
  await expect(page.getByTestId('status-badge')).toHaveAttribute('data-status', 'CLOSED')
  await page.reload()
  await expect(page.getByTestId('status-badge')).toHaveAttribute('data-status', 'CLOSED')
  await expect(page.getByText('הפנייה סגורה. מצב סגור הוא סופי.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'פתיחה מחדש' })).toHaveCount(0)
  await shot(page, '02-ticket-closed')

  // 10. A new reply from the customer opens a new ticket linked to the closed one.
  const followUp = ingestFixture('course-login-001-reply')
  expect(followUp.result).toBe('created')
  expect(followUp.ticketId).not.toBe(ticketId)
  await page.goto(`/tickets/${followUp.ticketId}`)
  await expect(page.getByTestId('status-badge')).toHaveAttribute('data-status', 'OPEN')
  await expect(page.getByTestId('parent-ticket')).toContainText(`#${ticketId}`)

  // Back in the list, the filters survive a visit to a ticket.
  await page.goto('/tickets?status=OPEN')
  await page.getByTestId('ticket-row').first().getByRole('link').first().click()
  await page.getByRole('link', { name: '→ חזרה לרשימת הפניות' }).click()
  await expect(page).toHaveURL(/status=OPEN/)

  // 11. Roles: the agent cannot reach the users screen or its API.
  await page.goto('/users')
  await expect(page).toHaveURL(/\/$/)
  expect((await page.request.get(`${API}/api/users`)).status()).toBe(403)
  await signOut(page)
  expect((await page.request.get(`${API}/api/users`)).status()).toBe(401)

  // The admin can.
  await signIn(page, env.ADMIN_EMAIL as string, env.ADMIN_PASSWORD as string)
  await page.getByRole('link', { name: 'משתמשים' }).click()
  await expect(page.getByRole('heading', { name: 'ניהול משתמשים' })).toBeVisible()
  await expect(page.locator(`[data-testid="user-row"][data-email="${env.AGENT_EMAIL}"]`)).toBeVisible()
  await shot(page, '03-admin-users')
  await page.goto('/')
  await expect(page.getByTestId('status-card-OPEN-count')).toBeVisible()
  await shot(page, '04-dashboard')
  await page.goto('/tickets')
  await expect(page.getByTestId('ticket-row').first()).toBeVisible()
  await shot(page, '05-ticket-list')
})

test('dashboard cards open the matching filtered list', async ({ page }) => {
  await signIn(page, env.AGENT_EMAIL as string, env.AGENT_PASSWORD as string)
  const count = Number(await page.getByTestId('status-card-OPEN-count').textContent())
  await page.getByTestId('status-card-OPEN').click()
  await expect(page).toHaveURL(/status=OPEN/)
  if (count === 0) await expect(page.getByText('לא נמצאו פניות')).toBeVisible()
  else await expect(page.getByTestId('ticket-total')).toHaveText(`${count} פניות`)
  await page.goto('/tickets?q=no-such-ticket-xyz')
  await expect(page.getByText('לא נמצאו פניות שמתאימות למסננים.')).toBeVisible()
})

test('an admin creates an agent who can then sign in', async ({ page }) => {
  await signIn(page, env.ADMIN_EMAIL as string, env.ADMIN_PASSWORD as string)
  await page.goto('/users')
  const email = `ui-agent-${Date.now()}@test.local`
  const form = page.getByRole('form', { name: 'יצירת נציג' })
  await form.getByLabel('שם').fill('UI Agent')
  await form.getByLabel('דוא״ל').fill(email)
  await form.getByLabel('סיסמה ראשונית').fill('ui-agent-pass-123')
  await form.getByRole('button', { name: 'יצירת נציג' }).click()
  await expect(page.locator(`[data-testid="user-row"][data-email="${email}"]`)).toBeVisible()
  // Duplicate email is rejected with a clear message.
  await form.getByLabel('שם').fill('Copy')
  await form.getByLabel('דוא״ל').fill(email)
  await form.getByLabel('סיסמה ראשונית').fill('ui-agent-pass-123')
  await form.getByRole('button', { name: 'יצירת נציג' }).click()
  await expect(page.getByText('כבר קיים משתמש עם כתובת הדוא״ל הזו.')).toBeVisible()
  await signOut(page)
  await signIn(page, email, 'ui-agent-pass-123')
  await expect(page.getByTestId('current-user')).toContainText('נציג')
})
