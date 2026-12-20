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
    .min(1, { error: 'Enter your email.' })
    .pipe(z.email({ error: 'Enter a valid email address.' })),
  password: z.string().min(1, { error: 'Enter your password.' }),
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
              ? 'Incorrect email or password.'
              : error.message || 'Sign-in failed. Please try again.',
        })
        return
      }
      navigate(target, { replace: true })
    } catch {
      setError('root.server', { message: 'Could not reach the server. Is it running?' })
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>
            <h1 className="text-2xl font-bold text-primary">Helpdesk</h1>
          </CardTitle>
          <CardDescription>Sign in to your account</CardDescription>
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
                <FieldLabel htmlFor="email">Email</FieldLabel>
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  aria-invalid={!!errors.email}
                  aria-describedby={errors.email ? 'email-error' : undefined}
                  {...register('email')}
                />
                <FieldError id="email-error" errors={[errors.email]} />
              </Field>

              <Field data-invalid={!!errors.password}>
                <FieldLabel htmlFor="password">Password</FieldLabel>
                <Input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  aria-invalid={!!errors.password}
                  aria-describedby={errors.password ? 'password-error' : undefined}
                  {...register('password')}
                />
                <FieldError id="password-error" errors={[errors.password]} />
              </Field>

              <Button type="submit" size="lg" disabled={isSubmitting}>
                {isSubmitting ? 'Signing in…' : 'Sign in'}
              </Button>
            </FieldGroup>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
