import { Badge } from '@/components/ui/badge'
import { categoryLabel, statusLabel, type TicketCategory, type TicketStatus } from '../lib/labels.ts'

const statusVariant: Record<TicketStatus, 'default' | 'secondary' | 'outline'> = {
  OPEN: 'default',
  RESOLVED: 'secondary',
  CLOSED: 'outline',
}

export function StatusBadge({ status }: { status: TicketStatus }) {
  return (
    <Badge variant={statusVariant[status]} data-testid="status-badge" data-status={status}>
      {statusLabel[status]}
    </Badge>
  )
}

export function CategoryBadge({ category }: { category: TicketCategory }) {
  return (
    <Badge variant="outline" data-testid="category-badge" data-category={category}>
      {categoryLabel[category]}
    </Badge>
  )
}

/** Marks features that run in mock (demo) mode. */
export function MockBadge({ what }: { what: string }) {
  return (
    <Badge variant="secondary" className="border-amber-300 bg-amber-100 text-amber-900">
      {what} במצב הדגמה (mock)
    </Badge>
  )
}
