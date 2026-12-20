import { useEffect, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { apiRequest } from '../api.ts'
import { useAsync } from '../hooks/useAsync.ts'
import { CATEGORIES, categoryLabel, formatDate, STATUSES, statusLabel, type TicketCategory, type TicketStatus } from '../lib/labels.ts'
import { CategoryBadge, StatusBadge } from '../components/Badges.tsx'
import { Empty, ErrorState, Loading } from '../components/States.tsx'

type TicketRow = {
  id: number
  subject: string
  customerEmail: string
  status: TicketStatus
  category: TicketCategory
  parentTicketId: number | null
  updatedAt: string
  messageCount: number
}
type TicketList = { items: TicketRow[]; total: number; page: number; pageSize: number; totalPages: number }

const ALL = 'ALL'
const PAGE_SIZE = 10

export default function TicketsPage() {
  // Filters live in the URL, so they survive opening a ticket and coming back.
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const status = params.get('status') ?? ALL
  const category = params.get('category') ?? ALL
  const q = params.get('q') ?? ''
  const sort = params.get('sort') ?? 'updated_desc'
  const page = Number(params.get('page') ?? 1)
  const [search, setSearch] = useState(q)

  useEffect(() => setSearch(q), [q])

  const query = new URLSearchParams({ sort, page: String(page), pageSize: String(PAGE_SIZE) })
  if (status !== ALL) query.set('status', status)
  if (category !== ALL) query.set('category', category)
  if (q) query.set('q', q)
  const queryString = query.toString()

  const { state, reload } = useAsync(() => apiRequest<TicketList>(`/api/tickets?${queryString}`), [queryString])

  function update(changes: Record<string, string | null>) {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(changes)) {
      if (value === null || value === '' || value === ALL) next.delete(key)
      else next.set(key, value)
    }
    if (!('page' in changes)) next.delete('page')
    setParams(next)
  }

  return (
    <section className="space-y-6">
      <h1 className="text-2xl font-bold">פניות</h1>

      <form
        className="flex flex-wrap items-end gap-3"
        role="search"
        onSubmit={(e) => {
          e.preventDefault()
          update({ q: search.trim() })
        }}
      >
        <label className="grid gap-1 text-sm">
          חיפוש בנושא או בכתובת הפונה
          <Input value={search} onChange={(e) => setSearch(e.target.value)} className="w-64" name="q" maxLength={200} />
        </label>
        <Button type="submit" variant="outline">
          חיפוש
        </Button>
        <label className="grid gap-1 text-sm">
          מצב
          <Select value={status} onValueChange={(v) => update({ status: v })}>
            <SelectTrigger className="w-36" aria-label="סינון לפי מצב">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>הכול</SelectItem>
              {STATUSES.map((s) => (
                <SelectItem key={s} value={s}>
                  {statusLabel[s]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
        <label className="grid gap-1 text-sm">
          קטגוריה
          <Select value={category} onValueChange={(v) => update({ category: v })}>
            <SelectTrigger className="w-40" aria-label="סינון לפי קטגוריה">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>הכול</SelectItem>
              {CATEGORIES.map((c) => (
                <SelectItem key={c} value={c}>
                  {categoryLabel[c]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
        <label className="grid gap-1 text-sm">
          מיון
          <Select value={sort} onValueChange={(v) => update({ sort: v === 'updated_desc' ? null : v })}>
            <SelectTrigger className="w-44" aria-label="מיון">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="updated_desc">עודכנו לאחרונה</SelectItem>
              <SelectItem value="updated_asc">עודכנו מזמן</SelectItem>
            </SelectContent>
          </Select>
        </label>
        {(status !== ALL || category !== ALL || q) && (
          <Button type="button" variant="ghost" onClick={() => setParams(new URLSearchParams())}>
            ניקוי מסננים
          </Button>
        )}
      </form>

      {state.kind === 'loading' && <Loading text="טוען פניות…" />}
      {state.kind === 'error' && <ErrorState error={state.error} onRetry={reload} />}
      {state.kind === 'ok' && state.data.items.length === 0 && <Empty text="לא נמצאו פניות שמתאימות למסננים." />}
      {state.kind === 'ok' && state.data.items.length > 0 && (
        <>
          <p className="text-sm text-muted-foreground" data-testid="ticket-total">
            {state.data.total} פניות
          </p>
          <div className="rounded-xl border bg-white">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-start">#</TableHead>
                  <TableHead className="text-start">נושא</TableHead>
                  <TableHead className="text-start">פונה</TableHead>
                  <TableHead className="text-start">מצב</TableHead>
                  <TableHead className="text-start">קטגוריה</TableHead>
                  <TableHead className="text-start">עדכון אחרון</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {state.data.items.map((t) => (
                  <TableRow key={t.id} data-testid="ticket-row">
                    <TableCell>{t.id}</TableCell>
                    <TableCell>
                      <Link
                        to={`/tickets/${t.id}`}
                        state={{ listSearch: location.search }}
                        className="font-medium text-primary hover:underline"
                      >
                        {t.subject}
                      </Link>
                      {t.parentTicketId && <span className="ms-2 text-xs text-muted-foreground">המשך של #{t.parentTicketId}</span>}
                    </TableCell>
                    <TableCell dir="ltr" className="text-end">
                      {t.customerEmail}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={t.status} />
                    </TableCell>
                    <TableCell>
                      <CategoryBadge category={t.category} />
                    </TableCell>
                    <TableCell>{formatDate(t.updatedAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <nav className="flex items-center gap-3" aria-label="עימוד">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => update({ page: String(page - 1) })}>
              הקודם
            </Button>
            <span className="text-sm">
              עמוד {state.data.page} מתוך {state.data.totalPages}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= state.data.totalPages}
              onClick={() => update({ page: String(page + 1) })}
            >
              הבא
            </Button>
          </nav>
        </>
      )}
    </section>
  )
}
