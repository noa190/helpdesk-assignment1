import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { ApiError, apiRequest } from '../api.ts'
import { useAsync } from '../hooks/useAsync.ts'
import {
  auditLabel,
  CATEGORIES,
  categoryLabel,
  errorText,
  formatDate,
  messageStatusLabel,
  statusLabel,
  transitions,
  type TicketCategory,
  type TicketStatus,
} from '../lib/labels.ts'
import { CategoryBadge, MockBadge, StatusBadge } from '../components/Badges.tsx'
import { ErrorState, Loading } from '../components/States.tsx'

type Message = {
  id: number
  direction: 'INBOUND' | 'OUTBOUND'
  status: string
  fromEmail: string
  toEmail: string
  subject: string
  bodyText: string
  createdAt: string
  author: { id: number; name: string } | null
}
type AuditEvent = {
  id: number
  action: string
  actorType: 'USER' | 'SYSTEM'
  details: Record<string, unknown> | null
  createdAt: string
  actor: { id: number; name: string } | null
}
type Draft = { id: number; body: string; version: number; updatedAt: string; updatedBy: { name: string } }
type TicketLink = { id: number; subject: string; status: TicketStatus }
type Ticket = {
  id: number
  subject: string
  status: TicketStatus
  category: TicketCategory
  customerEmail: string
  customerName: string | null
  version: number
  createdAt: string
  updatedAt: string
  messages: Message[]
  auditEvents: AuditEvent[]
  draft: Draft | null
  parentTicket: TicketLink | null
  followUps: TicketLink[]
}

type Classification = { category: TicketCategory; reason: string }
type Summary = { problem: string; actionsTaken: string[]; missingInfo: string[]; sourceMessageIds: number[] }
type Suggestion = { type: 'answer' | 'clarification'; body: string; sources: { key: string; version: number; title: string }[] }

function auditText(event: AuditEvent) {
  const d = event.details ?? {}
  const base = auditLabel[event.action] ?? event.action
  if (event.action === 'STATUS_CHANGED') return `${base}: ${statusLabel[d.from as TicketStatus]} ← ${statusLabel[d.to as TicketStatus]}`
  if (event.action === 'CATEGORY_CHANGED')
    return `${base}: ${categoryLabel[d.from as TicketCategory]} ← ${categoryLabel[d.to as TicketCategory]}${d.source === 'ai_suggestion' ? ' (לפי הצעת AI שאושרה)' : ''}`
  if (event.action === 'TICKET_CREATED' && d.reason === 'reply_to_closed_ticket') return `${base} (המשך לפנייה סגורה #${String(d.parentTicketId)})`
  if (event.action === 'TICKET_CREATED' && d.reason === 'sender_mismatch') return `${base} (שולח שאינו תואם לשרשור #${String(d.referencedTicketId)})`
  return base
}

export default function TicketDetailPage() {
  const id = Number(useParams().id)
  const location = useLocation()
  const listSearch = (location.state as { listSearch?: string } | null)?.listSearch ?? ''
  const { state, reload } = useAsync(() => apiRequest<Ticket>(`/api/tickets/${id}`), [id])
  const [actionError, setActionError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // While a reply waits in the outbox, poll so "sent" appears once the worker confirms it.
  const waiting = state.kind === 'ok' && state.data.messages.some((m) => m.status === 'QUEUED')
  useEffect(() => {
    if (!waiting) return
    const timer = setInterval(() => void reload(), 1500)
    return () => clearInterval(timer)
  }, [waiting, reload])

  if (!Number.isInteger(id) || id <= 0) return <ErrorState error={new Error('מזהה פנייה לא תקין')} />
  if (state.kind === 'loading') return <Loading text="טוען פנייה…" />
  if (state.kind === 'error') return <ErrorState error={state.error} onRetry={reload} />
  const ticket = state.data
  const closed = ticket.status === 'CLOSED'

  async function run(action: () => Promise<unknown>) {
    setBusy(true)
    setActionError(null)
    try {
      await action()
    } catch (error) {
      setActionError(errorText(error))
    } finally {
      setBusy(false)
      await reload()
    }
  }

  const changeStatus = (status: TicketStatus) =>
    run(() => apiRequest(`/api/tickets/${id}/status`, { method: 'PATCH', body: { status, version: ticket.version } }))

  const changeCategory = (category: TicketCategory, source: 'manual' | 'ai_suggestion') =>
    run(() =>
      apiRequest(`/api/tickets/${id}/category`, { method: 'PATCH', body: { category, version: ticket.version, source } }),
    )

  return (
    <section className="space-y-6">
      <Link to={`/tickets${listSearch}`} className="text-sm text-primary hover:underline">
        → חזרה לרשימת הפניות
      </Link>

      <header className="space-y-2">
        <h1 className="text-2xl font-bold" data-testid="ticket-subject">
          #{ticket.id} {ticket.subject}
        </h1>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <StatusBadge status={ticket.status} />
          <CategoryBadge category={ticket.category} />
          <span className="text-muted-foreground">
            פונה: {ticket.customerName ? `${ticket.customerName} ` : ''}
            <span dir="ltr">&lt;{ticket.customerEmail}&gt;</span>
          </span>
          <span className="text-muted-foreground">נפתחה {formatDate(ticket.createdAt)}</span>
          <span className="text-muted-foreground" data-testid="ticket-version">
            גרסה {ticket.version}
          </span>
        </div>
        {ticket.parentTicket && (
          <p className="text-sm" data-testid="parent-ticket">
            המשך לפנייה{' '}
            <Link className="text-primary hover:underline" to={`/tickets/${ticket.parentTicket.id}`}>
              #{ticket.parentTicket.id} {ticket.parentTicket.subject}
            </Link>
          </p>
        )}
        {ticket.followUps.length > 0 && (
          <p className="text-sm">
            פניות המשך:{' '}
            {ticket.followUps.map((f) => (
              <Link key={f.id} className="me-2 text-primary hover:underline" to={`/tickets/${f.id}`}>
                #{f.id}
              </Link>
            ))}
          </p>
        )}
      </header>

      {actionError && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{actionError}</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>טיפול</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-3">
          {closed ? (
            <p className="text-muted-foreground">הפנייה סגורה. מצב סגור הוא סופי.</p>
          ) : (
            transitions[ticket.status].map((t) => (
              <Button key={t.to} onClick={() => void changeStatus(t.to)} disabled={busy} variant={t.to === 'OPEN' ? 'outline' : 'default'}>
                {t.label}
              </Button>
            ))
          )}
          {!closed && (
            <label className="ms-auto flex items-center gap-2 text-sm">
              קטגוריה
              <Select value={ticket.category} onValueChange={(v) => void changeCategory(v as TicketCategory, 'manual')} disabled={busy}>
                <SelectTrigger className="w-40" aria-label="שינוי קטגוריה">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CATEGORIES.map((c) => (
                    <SelectItem key={c} value={c}>
                      {categoryLabel[c]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>התכתבות</CardTitle>
            </CardHeader>
            <CardContent>
              {ticket.messages.length === 0 ? (
                <p className="text-muted-foreground">אין הודעות בפנייה זו.</p>
              ) : (
                <ol className="space-y-4" data-testid="messages">
                  {ticket.messages.map((m) => (
                    <li
                      key={m.id}
                      id={`message-${m.id}`}
                      data-testid="message"
                      data-direction={m.direction}
                      data-status={m.status}
                      className={`rounded-lg border p-3 ${m.direction === 'OUTBOUND' ? 'bg-sky-50' : 'bg-white'}`}
                    >
                      <div className="mb-2 flex flex-wrap gap-2 text-xs text-muted-foreground">
                        <span className="font-medium text-foreground">
                          {m.direction === 'INBOUND' ? 'מהלקוח' : `תשובה${m.author ? ` של ${m.author.name}` : ''}`}
                        </span>
                        <span>הודעה {m.id}</span>
                        <span dir="ltr">
                          {m.fromEmail} → {m.toEmail}
                        </span>
                        <span>{formatDate(m.createdAt)}</span>
                        <span data-testid="message-status">{messageStatusLabel[m.status] ?? m.status}</span>
                      </div>
                      {/* Email content is shown as plain text, never as HTML. */}
                      <pre dir="auto" className="font-sans text-sm whitespace-pre-wrap break-words">
                        {m.bodyText}
                      </pre>
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>

          {!closed && <DraftEditor ticket={ticket} onChanged={reload} />}
        </div>

        <div className="space-y-6">
          <AiPanel ticket={ticket} busy={busy} onApproveCategory={(c) => void changeCategory(c, 'ai_suggestion')} />
          <Card>
            <CardHeader>
              <CardTitle>היסטוריית פעולות</CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="space-y-2 text-sm" data-testid="audit-log">
                {ticket.auditEvents.map((e) => (
                  <li key={e.id} data-action={e.action}>
                    <span className="font-medium">{auditText(e)}</span>
                    <span className="block text-xs text-muted-foreground">
                      {e.actorType === 'SYSTEM' ? 'מערכת' : (e.actor?.name ?? 'משתמש')} · {formatDate(e.createdAt)}
                    </span>
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
        </div>
      </div>
    </section>
  )
}

function AiPanel({ ticket, busy, onApproveCategory }: { ticket: Ticket; busy: boolean; onApproveCategory: (c: TicketCategory) => void }) {
  const [classification, setClassification] = useState<Classification | null>(null)
  const [summary, setSummary] = useState<Summary | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState<string | null>(null)

  async function call<T>(name: string, path: string, set: (v: T) => void) {
    setLoading(name)
    setError(null)
    try {
      set(await apiRequest<T>(path, { method: 'POST', body: {} }))
    } catch (e) {
      setError(errorText(e))
    } finally {
      setLoading(null)
    }
  }

  return (
    <Card data-testid="ai-panel">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          סיוע AI <MockBadge what="AI" />
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <p className="text-muted-foreground">הצעות בלבד: דבר אינו משתנה או נשלח בלי אישור שלך.</p>
        {error && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <div className="space-y-2">
          <Button size="sm" variant="outline" disabled={loading !== null} onClick={() => void call<Classification>('classify', `/api/tickets/${ticket.id}/ai/classify`, setClassification)}>
            {loading === 'classify' ? 'מסווג…' : 'הצעת קטגוריה'}
          </Button>
          {classification && (
            <div className="rounded-md border p-2" data-testid="ai-classification" data-category={classification.category}>
              <p>
                הצעה: <strong>{categoryLabel[classification.category]}</strong>
              </p>
              <p className="text-muted-foreground">{classification.reason}</p>
              {ticket.status !== 'CLOSED' &&
                (classification.category === ticket.category ? (
                  <p className="text-muted-foreground">זו כבר הקטגוריה של הפנייה.</p>
                ) : (
                  <Button size="sm" className="mt-2" disabled={busy} onClick={() => onApproveCategory(classification.category)}>
                    אישור הקטגוריה המוצעת
                  </Button>
                ))}
            </div>
          )}
        </div>
        <div className="space-y-2">
          <Button size="sm" variant="outline" disabled={loading !== null} onClick={() => void call<Summary>('summary', `/api/tickets/${ticket.id}/ai/summary`, setSummary)}>
            {loading === 'summary' ? 'מסכם…' : 'סיכום הפנייה'}
          </Button>
          {summary && (
            <div className="space-y-1 rounded-md border p-2" data-testid="ai-summary">
              <p>
                <strong>הבעיה:</strong> <span dir="auto">{summary.problem}</span>
              </p>
              <p>
                <strong>פעולות שבוצעו:</strong> {summary.actionsTaken.join(' ')}
              </p>
              <p>
                <strong>מידע חסר:</strong> {summary.missingInfo.length ? summary.missingInfo.join(', ') : 'אין'}
              </p>
              <p className="text-muted-foreground">
                מבוסס על הודעות:{' '}
                {summary.sourceMessageIds.map((mid) => (
                  <a key={mid} href={`#message-${mid}`} className="me-1 text-primary hover:underline">
                    {mid}
                  </a>
                ))}
              </p>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

function DraftEditor({ ticket, onChanged }: { ticket: Ticket; onChanged: () => Promise<void> }) {
  const [body, setBody] = useState(ticket.draft?.body ?? '')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null)
  const [working, setWorking] = useState<string | null>(null)
  const [reviewOpen, setReviewOpen] = useState(false)
  const approvalKey = useRef<string | null>(null)
  const saved = ticket.draft
  const dirty = (saved?.body ?? '') !== body

  // Pick up a newer saved draft (e.g. after reload) when nothing is being edited.
  const lastSavedId = useRef(saved ? `${saved.id}:${saved.version}` : '')
  useEffect(() => {
    const key = saved ? `${saved.id}:${saved.version}` : ''
    if (key !== lastSavedId.current) {
      lastSavedId.current = key
      setBody(saved?.body ?? '')
    }
  }, [saved])

  async function act(name: string, fn: () => Promise<void>) {
    setWorking(name)
    setError(null)
    setNotice(null)
    try {
      await fn()
    } catch (e) {
      setError(errorText(e))
      if (e instanceof ApiError && e.code === 'stale_version') await onChanged()
    } finally {
      setWorking(null)
    }
  }

  const save = () =>
    act('save', async () => {
      await apiRequest(`/api/tickets/${ticket.id}/draft`, {
        method: 'PUT',
        body: saved ? { body, version: saved.version } : { body },
      })
      setNotice('הטיוטה נשמרה. דבר לא נשלח.')
      await onChanged()
    })

  const suggest = () =>
    act('suggest', async () => {
      setSuggestion(await apiRequest<Suggestion>(`/api/tickets/${ticket.id}/ai/suggest-reply`, { method: 'POST', body: {} }))
    })

  const polish = () =>
    act('polish', async () => {
      const result = await apiRequest<{ body: string }>('/api/ai/polish', { method: 'POST', body: { text: body } })
      setBody(result.body)
      setNotice('הניסוח לוטש. בדקו ושמרו את הטיוטה.')
    })

  function openReview() {
    // One key per review: a double click or a retry reuses it, so only one email is queued.
    approvalKey.current = crypto.randomUUID()
    setReviewOpen(true)
  }

  const approve = () =>
    act('approve', async () => {
      if (!saved) return
      await apiRequest(`/api/drafts/${saved.id}/approve`, {
        method: 'POST',
        body: { idempotencyKey: approvalKey.current, version: saved.version, body: saved.body.trim() },
      })
      setReviewOpen(false)
      setBody('')
      setSuggestion(null)
      setNotice('התשובה אושרה ונכנסה לתור השליחה.')
      await onChanged()
    })

  return (
    <Card>
      <CardHeader>
        <CardTitle>טיוטת תשובה</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {error && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {notice && (
          <p role="status" className="text-sm text-emerald-700">
            {notice}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => void suggest()} disabled={working !== null}>
            {working === 'suggest' ? 'מכין הצעה…' : 'הצעת תשובה (AI)'}
          </Button>
        </div>
        {suggestion && (
          <div className="space-y-2 rounded-md border bg-amber-50 p-3 text-sm" data-testid="ai-suggestion" data-type={suggestion.type}>
            <p className="font-medium">{suggestion.type === 'clarification' ? 'אין ידע מתאים: מוצעת בקשת הבהרה' : 'הצעת תשובה'}</p>
            <pre dir="auto" className="font-sans whitespace-pre-wrap">
              {suggestion.body}
            </pre>
            {suggestion.sources.length > 0 && (
              <p data-testid="ai-sources">
                מקורות:{' '}
                {suggestion.sources.map((s) => (
                  <span key={s.key} className="me-2 rounded bg-white px-1 font-mono" title={s.title}>
                    {s.key} (גרסה {s.version})
                  </span>
                ))}
              </p>
            )}
            <Button size="sm" onClick={() => setBody(suggestion.body)}>
              העברה לטיוטה
            </Button>
          </div>
        )}
        <label className="grid gap-1 text-sm">
          תוכן התשובה
          <Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={8} dir="auto" name="draft" maxLength={20000} />
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => void save()} disabled={working !== null || !dirty}>
            {working === 'save' ? 'שומר…' : 'שמירת טיוטה'}
          </Button>
          <Button variant="outline" onClick={() => void polish()} disabled={working !== null || !body.trim()}>
            {working === 'polish' ? 'מלטש…' : 'ליטוש ניסוח (AI)'}
          </Button>
          <Button variant="secondary" onClick={openReview} disabled={working !== null || !saved || dirty || !saved.body.trim()}>
            תצוגה מקדימה ואישור שליחה
          </Button>
          {saved && (
            <span className="text-xs text-muted-foreground">
              נשמרה {formatDate(saved.updatedAt)} ע״י {saved.updatedBy.name} · גרסה {saved.version}
              {dirty && ' · יש שינויים שלא נשמרו'}
            </span>
          )}
        </div>
      </CardContent>

      <Dialog open={reviewOpen} onOpenChange={setReviewOpen}>
        <DialogContent dir="rtl">
          <DialogHeader>
            <DialogTitle>אישור שליחת תשובה</DialogTitle>
            <DialogDescription>בדקו את הנמען ואת התוכן. הנמען נקבע לפי הפנייה.</DialogDescription>
          </DialogHeader>
          {saved && (
            <div className="space-y-2 text-sm" data-testid="review">
              <p>
                אל: <span dir="ltr" data-testid="review-to">{ticket.customerEmail}</span>
              </p>
              <p>נושא: {/^re:/i.test(ticket.subject) ? ticket.subject : `Re: ${ticket.subject}`}</p>
              <pre dir="auto" className="max-h-64 overflow-auto rounded border bg-slate-50 p-2 font-sans whitespace-pre-wrap">
                {saved.body}
              </pre>
            </div>
          )}
          {error && <p className="text-sm text-red-700">{error}</p>}
          <DialogFooter>
            <Button onClick={() => void approve()} disabled={working === 'approve'}>
              {working === 'approve' ? 'מאשר…' : 'אישור ושליחה'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
