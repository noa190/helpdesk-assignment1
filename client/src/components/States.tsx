import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { errorText } from '../lib/labels.ts'

export function Loading({ text = 'טוען…' }: { text?: string }) {
  return (
    <p role="status" className="py-8 text-center text-muted-foreground">
      {text}
    </p>
  )
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <Alert variant="destructive" role="alert">
      <AlertDescription className="flex flex-wrap items-center gap-3">
        <span>שגיאה: {errorText(error)}</span>
        {onRetry && (
          <Button size="sm" variant="outline" onClick={onRetry}>
            נסו שוב
          </Button>
        )}
      </AlertDescription>
    </Alert>
  )
}

export function Empty({ text }: { text: string }) {
  return <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">{text}</p>
}
