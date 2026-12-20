import { useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { apiRequest } from '../api.ts'
import { useAsync } from '../hooks/useAsync.ts'
import { errorText, formatDate } from '../lib/labels.ts'
import { useSession } from '../lib/auth-client.ts'
import { Empty, ErrorState, Loading } from '../components/States.tsx'

type User = { id: number; name: string; email: string; role: 'ADMIN' | 'AGENT'; createdAt: string }

const email = z.string().trim().min(1, { error: 'הזינו דוא״ל.' }).pipe(z.email({ error: 'כתובת דוא״ל לא תקינה.' }))
const name = z.string().trim().min(1, { error: 'הזינו שם.' }).max(100)
// No role field: the server always creates agents.
const createSchema = z.object({
  name,
  email,
  password: z.string().min(8, { error: 'לפחות 8 תווים.' }).max(128),
})
const editSchema = z.object({ name, email })

export default function UsersPage() {
  const { state, reload } = useAsync(() => apiRequest<{ users: User[] }>('/api/users'), [])
  const { data: session } = useSession()
  const [editing, setEditing] = useState<User | null>(null)
  const [deleting, setDeleting] = useState<User | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  async function confirmDelete() {
    if (!deleting) return
    setDeleteError(null)
    try {
      await apiRequest(`/api/users/${deleting.id}`, { method: 'DELETE' })
      setNotice(`המשתמש ${deleting.email} נמחק וההתחברויות שלו בוטלו.`)
      setDeleting(null)
      await reload()
    } catch (error) {
      setDeleteError(errorText(error))
    }
  }

  return (
    <section className="space-y-6">
      <h1 className="text-2xl font-bold">ניהול משתמשים</h1>
      {notice && (
        <p role="status" className="text-sm text-emerald-700">
          {notice}
        </p>
      )}
      <CreateAgentForm
        onCreated={async (u) => {
          setNotice(`נוצר נציג חדש: ${u.email}`)
          await reload()
        }}
      />
      {state.kind === 'loading' && <Loading text="טוען משתמשים…" />}
      {state.kind === 'error' && <ErrorState error={state.error} onRetry={reload} />}
      {state.kind === 'ok' && state.data.users.length === 0 && <Empty text="אין משתמשים." />}
      {state.kind === 'ok' && state.data.users.length > 0 && (
        <div className="rounded-xl border bg-white">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-start">שם</TableHead>
                <TableHead className="text-start">דוא״ל</TableHead>
                <TableHead className="text-start">תפקיד</TableHead>
                <TableHead className="text-start">נוצר</TableHead>
                <TableHead className="text-start">פעולות</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {state.data.users.map((u) => (
                <TableRow key={u.id} data-testid="user-row" data-email={u.email}>
                  <TableCell>{u.name}</TableCell>
                  <TableCell dir="ltr" className="text-end">
                    {u.email}
                  </TableCell>
                  <TableCell>{u.role === 'ADMIN' ? 'מנהל' : 'נציג'}</TableCell>
                  <TableCell>{formatDate(u.createdAt)}</TableCell>
                  <TableCell className="space-x-2 space-x-reverse">
                    <Button size="sm" variant="outline" onClick={() => setEditing(u)}>
                      עריכה
                    </Button>
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => {
                        setDeleteError(null)
                        setDeleting(u)
                      }}
                      disabled={String(u.id) === session?.user.id}
                      title={String(u.id) === session?.user.id ? 'לא ניתן למחוק את עצמך' : undefined}
                    >
                      מחיקה
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {editing && (
        <EditUserDialog
          user={editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null)
            setNotice('הפרטים נשמרו.')
            await reload()
          }}
        />
      )}

      <Dialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <DialogContent dir="rtl">
          <DialogHeader>
            <DialogTitle>מחיקת משתמש</DialogTitle>
            <DialogDescription>
              למחוק את {deleting?.email}? ההתחברויות הפעילות שלו יבוטלו מיד. משתמש עם היסטוריית טיפול בפניות לא יימחק.
            </DialogDescription>
          </DialogHeader>
          {deleteError && (
            <Alert variant="destructive" role="alert">
              <AlertDescription>{deleteError}</AlertDescription>
            </Alert>
          )}
          <DialogFooter>
            <Button variant="destructive" onClick={() => void confirmDelete()}>
              מחיקה
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}

function CreateAgentForm({ onCreated }: { onCreated: (u: User) => Promise<void> }) {
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(createSchema), defaultValues: { name: '', email: '', password: '' } })

  async function onSubmit(values: z.output<typeof createSchema>) {
    try {
      const { user } = await apiRequest<{ user: User }>('/api/users', { method: 'POST', body: values })
      reset()
      await onCreated(user)
    } catch (error) {
      setError('root.server', { message: errorText(error) })
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>יצירת נציג</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit(onSubmit)} noValidate aria-label="יצירת נציג">
          <FieldGroup className="grid gap-4 sm:grid-cols-3">
            {errors.root?.server && (
              <Alert variant="destructive" className="sm:col-span-3" role="alert">
                <AlertDescription>{errors.root.server.message}</AlertDescription>
              </Alert>
            )}
            <Field data-invalid={!!errors.name}>
              <FieldLabel htmlFor="new-name">שם</FieldLabel>
              <Input id="new-name" aria-invalid={!!errors.name} {...register('name')} />
              <FieldError errors={[errors.name]} />
            </Field>
            <Field data-invalid={!!errors.email}>
              <FieldLabel htmlFor="new-email">דוא״ל</FieldLabel>
              <Input id="new-email" type="email" dir="ltr" aria-invalid={!!errors.email} {...register('email')} />
              <FieldError errors={[errors.email]} />
            </Field>
            <Field data-invalid={!!errors.password}>
              <FieldLabel htmlFor="new-password">סיסמה ראשונית</FieldLabel>
              <Input id="new-password" type="password" autoComplete="new-password" dir="ltr" aria-invalid={!!errors.password} {...register('password')} />
              <FieldError errors={[errors.password]} />
            </Field>
            <div className="sm:col-span-3">
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? 'יוצר…' : 'יצירת נציג'}
              </Button>
            </div>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  )
}

function EditUserDialog({ user, onClose, onSaved }: { user: User; onClose: () => void; onSaved: () => Promise<void> }) {
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(editSchema), defaultValues: { name: user.name, email: user.email } })

  async function onSubmit(values: z.output<typeof editSchema>) {
    try {
      await apiRequest(`/api/users/${user.id}`, { method: 'PATCH', body: values })
      await onSaved()
    } catch (error) {
      setError('root.server', { message: errorText(error) })
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent dir="rtl">
        <DialogHeader>
          <DialogTitle>עריכת משתמש</DialogTitle>
          <DialogDescription>אפשר לשנות שם ודוא״ל. התפקיד נקבע בשרת.</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} noValidate>
          <FieldGroup>
            {errors.root?.server && (
              <Alert variant="destructive" role="alert">
                <AlertDescription>{errors.root.server.message}</AlertDescription>
              </Alert>
            )}
            <Field data-invalid={!!errors.name}>
              <FieldLabel htmlFor="edit-name">שם</FieldLabel>
              <Input id="edit-name" {...register('name')} />
              <FieldError errors={[errors.name]} />
            </Field>
            <Field data-invalid={!!errors.email}>
              <FieldLabel htmlFor="edit-email">דוא״ל</FieldLabel>
              <Input id="edit-email" type="email" dir="ltr" {...register('email')} />
              <FieldError errors={[errors.email]} />
            </Field>
            <DialogFooter>
              <Button type="submit" disabled={isSubmitting}>
                שמירה
              </Button>
            </DialogFooter>
          </FieldGroup>
        </form>
      </DialogContent>
    </Dialog>
  )
}
