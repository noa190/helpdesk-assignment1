import { useState } from 'react'
import { Link } from 'react-router'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { apiRequest } from '../api.ts'
import { useAsync } from '../hooks/useAsync.ts'
import { errorText, formatDate } from '../lib/labels.ts'
import { Empty, ErrorState, Loading } from '../components/States.tsx'

type Item = {
  id: number
  status: 'FAILED' | 'UNKNOWN'
  attempts: number
  lastError: string | null
  updatedAt: string
  message: { id: number; ticketId: number; toEmail: string; subject: string }
}

/** Admin only: outbox items that failed or whose delivery is unknown. */
export default function OutboxPage() {
  const { state, reload } = useAsync(() => apiRequest<{ items: Item[] }>('/api/outbox/problems'), [])
  const [error, setError] = useState<string | null>(null)

  async function retry(item: Item) {
    if (
      item.status === 'UNKNOWN' &&
      !window.confirm('ייתכן שההודעה כבר הגיעה ללקוח. שליחה חוזרת עלולה ליצור כפילות. להמשיך?')
    ) {
      return
    }
    setError(null)
    try {
      await apiRequest(`/api/outbox/${item.id}/retry`, { method: 'POST' })
      await reload()
    } catch (e) {
      setError(errorText(e))
    }
  }

  return (
    <section className="space-y-6">
      <h1 className="text-2xl font-bold">תקלות בתור השליחה</h1>
      <p className="text-sm text-muted-foreground">
        פריטים שנכשלו או שתוצאתם לא ידועה. פריט "לא ידוע" לא נשלח שוב אוטומטית; שליחה חוזרת היא החלטה שלך.
      </p>
      {error && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {state.kind === 'loading' && <Loading />}
      {state.kind === 'error' && <ErrorState error={state.error} onRetry={reload} />}
      {state.kind === 'ok' && state.data.items.length === 0 && <Empty text="אין תקלות שליחה." />}
      {state.kind === 'ok' && state.data.items.length > 0 && (
        <div className="rounded-xl border bg-white">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-start">פריט</TableHead>
                <TableHead className="text-start">פנייה</TableHead>
                <TableHead className="text-start">נמען</TableHead>
                <TableHead className="text-start">מצב</TableHead>
                <TableHead className="text-start">ניסיונות</TableHead>
                <TableHead className="text-start">שגיאה</TableHead>
                <TableHead className="text-start">עודכן</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {state.data.items.map((item) => (
                <TableRow key={item.id} data-testid="outbox-row">
                  <TableCell>{item.id}</TableCell>
                  <TableCell>
                    <Link to={`/tickets/${item.message.ticketId}`} className="text-primary hover:underline">
                      #{item.message.ticketId}
                    </Link>
                  </TableCell>
                  <TableCell dir="ltr" className="text-end">
                    {item.message.toEmail}
                  </TableCell>
                  <TableCell>{item.status === 'FAILED' ? 'נכשל' : 'לא ידוע'}</TableCell>
                  <TableCell>{item.attempts}</TableCell>
                  <TableCell className="max-w-xs truncate" title={item.lastError ?? ''}>
                    {item.lastError}
                  </TableCell>
                  <TableCell>{formatDate(item.updatedAt)}</TableCell>
                  <TableCell>
                    <Button size="sm" variant="outline" onClick={() => void retry(item)}>
                      שליחה חוזרת
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </section>
  )
}
