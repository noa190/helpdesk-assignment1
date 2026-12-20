import { zodResolver } from '@hookform/resolvers/zod'
import { useForm } from 'react-hook-form'
import { Navigate, useLocation, useNavigate } from 'react-router'
import { z } from 'zod'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { signIn, useSession } from '../lib/auth-client.ts'

const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, { error: 'הזינו דוא״ל.' })
    .pipe(z.email({ error: 'כתובת דוא״ל לא תקינה.' })),
  password: z.string().min(1, { error: 'הזינו סיסמה.' }),
})

type LoginValues = z.output<typeof loginSchema>

// Where to go after login: the protected page that redirected here, or home.
function redirectTarget(state: unknown): string {
  if (state && typeof state === 'object' && 'from' in state && typeof state.from === 'string') {
    const from = state.from
    // Only follow same-app paths, never "//other-site".
    if (from.startsWith('/') && !from.startsWith('//') && from !== '/login') return from
  }
  return '/'
}

export default function LoginPage() {
  const { data: session, isPending } = useSession()
  const location = useLocation()
  const navigate = useNavigate()
  const target = redirectTarget(location.state)

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  })

  if (!isPending && session) {
    return <Navigate to={target} replace />
  }

  async function onSubmit(values: LoginValues) {
    try {
      const { error } = await signIn.email(values)
      if (error) {
        setError('root.server', {
          message:
            error.status === 401
              ? 'דוא״ל או סיסמה שגויים.'
              : error.message || 'הכניסה נכשלה. נסו שוב.',
        })
        return
      }
      navigate(target, { replace: true })
    } catch {
      setError('root.server', { message: 'אין חיבור לשרת. ודאו שהשרת פועל.' })
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>
            <h1 className="text-2xl font-bold text-primary">Helpdesk</h1>
          </CardTitle>
          <CardDescription>כניסה לחשבון</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit(onSubmit)} noValidate>
            <FieldGroup>
              {errors.root?.server && (
                <Alert variant="destructive">
                  <AlertDescription>{errors.root.server.message}</AlertDescription>
                </Alert>
              )}

              <Field data-invalid={!!errors.email}>
                <FieldLabel htmlFor="email">דוא״ל</FieldLabel>
                <Input
                  id="email"
                  type="email"
                  dir="ltr"
                  autoComplete="email"
                  aria-invalid={!!errors.email}
                  aria-describedby={errors.email ? 'email-error' : undefined}
                  {...register('email')}
                />
                <FieldError id="email-error" errors={[errors.email]} />
              </Field>

              <Field data-invalid={!!errors.password}>
                <FieldLabel htmlFor="password">סיסמה</FieldLabel>
                <Input
                  id="password"
                  type="password"
                  dir="ltr"
                  autoComplete="current-password"
                  aria-invalid={!!errors.password}
                  aria-describedby={errors.password ? 'password-error' : undefined}
                  {...register('password')}
                />
                <FieldError id="password-error" errors={[errors.password]} />
              </Field>

              <Button type="submit" size="lg" disabled={isSubmitting}>
                {isSubmitting ? 'נכנס…' : 'כניסה'}
              </Button>
            </FieldGroup>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
