import { Link } from 'react-router'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { apiRequest } from '../api.ts'
import { useAsync } from '../hooks/useAsync.ts'
import { CATEGORIES, categoryLabel, formatDate, STATUSES, statusLabel, type TicketCategory, type TicketStatus } from '../lib/labels.ts'
import { Empty, ErrorState, Loading } from '../components/States.tsx'
import { CategoryBadge } from '../components/Badges.tsx'

type Dashboard = {
  total: number
  byStatus: Record<TicketStatus, number>
  byCategory: Record<TicketCategory, number>
  recentOpen: { id: number; subject: string; customerEmail: string; category: TicketCategory; updatedAt: string }[]
}

function CountCard({ to, label, count, testId }: { to: string; label: string; count: number; testId: string }) {
  return (
    <Link to={to} data-testid={testId} className="block rounded-xl focus-visible:ring-2 focus-visible:ring-ring">
      <Card className="transition hover:shadow-md">
        <CardHeader>
          <CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-3xl font-bold" data-testid={`${testId}-count`}>
            {count}
          </p>
        </CardContent>
      </Card>
    </Link>
  )
}

export default function DashboardPage() {
  const { state, reload } = useAsync(() => apiRequest<Dashboard>('/api/dashboard'), [])

  return (
    <section className="space-y-8">
      <h1 className="text-2xl font-bold">לוח בקרה</h1>
      {state.kind === 'loading' && <Loading />}
      {state.kind === 'error' && <ErrorState error={state.error} onRetry={reload} />}
      {state.kind === 'ok' && (
        <>
          <div>
            <h2 className="mb-3 font-semibold">לפי מצב (סה״כ {state.data.total})</h2>
            <div className="grid gap-4 sm:grid-cols-3">
              {STATUSES.map((s) => (
                <CountCard key={s} to={`/tickets?status=${s}`} label={statusLabel[s]} count={state.data.byStatus[s]} testId={`status-card-${s}`} />
              ))}
            </div>
          </div>
          <div>
            <h2 className="mb-3 font-semibold">לפי קטגוריה</h2>
            <div className="grid gap-4 sm:grid-cols-3">
              {CATEGORIES.map((c) => (
                <CountCard key={c} to={`/tickets?category=${c}`} label={categoryLabel[c]} count={state.data.byCategory[c]} testId={`category-card-${c}`} />
              ))}
            </div>
          </div>
          <div>
            <h2 className="mb-3 font-semibold">פניות פתוחות שעודכנו לאחרונה</h2>
            {state.data.recentOpen.length === 0 ? (
              <Empty text="אין פניות פתוחות." />
            ) : (
              <ul className="divide-y rounded-xl border bg-white">
                {state.data.recentOpen.map((t) => (
                  <li key={t.id} className="flex flex-wrap items-center gap-3 p-3">
                    <Link to={`/tickets/${t.id}`} className="font-medium text-primary hover:underline">
                      #{t.id} {t.subject}
                    </Link>
                    <CategoryBadge category={t.category} />
                    <span className="text-sm text-muted-foreground" dir="ltr">
                      {t.customerEmail}
                    </span>
                    <span className="ms-auto text-sm text-muted-foreground">{formatDate(t.updatedAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </section>
  )
}
