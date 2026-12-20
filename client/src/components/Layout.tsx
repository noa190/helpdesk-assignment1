import { useEffect, useState } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router'
import { Button } from '@/components/ui/button'
import { apiRequest } from '../api.ts'
import { signOut, useSession } from '../lib/auth-client.ts'
import { MockBadge } from './Badges.tsx'

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `rounded-md px-3 py-2 text-sm font-medium ${
    isActive ? 'text-primary underline decoration-2 underline-offset-8' : 'text-slate-700 hover:text-primary'
  }`

type Config = { aiMode: string; mailMode: string }

export default function Layout() {
  const { data: session } = useSession()
  const navigate = useNavigate()
  const [signingOut, setSigningOut] = useState(false)
  const [signOutError, setSignOutError] = useState<string | null>(null)
  const [config, setConfig] = useState<Config | null>(null)
  const isAdmin = session?.user.role === 'ADMIN'

  useEffect(() => {
    apiRequest<Config>('/api/config').then(setConfig, () => setConfig(null))
  }, [])

  async function handleSignOut() {
    setSigningOut(true)
    setSignOutError(null)
    try {
      const { error } = await signOut()
      if (error) {
        setSignOutError(error.message || 'היציאה נכשלה.')
        return
      }
      navigate('/login', { replace: true })
    } catch {
      setSignOutError('אין חיבור לשרת.')
    } finally {
      setSigningOut(false)
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <nav className="mx-auto flex max-w-6xl flex-wrap items-center gap-2 px-4 py-3" aria-label="ניווט ראשי">
          <span className="me-4 text-lg font-bold text-primary">Helpdesk</span>
          <NavLink to="/" end className={linkClass}>
            לוח בקרה
          </NavLink>
          <NavLink to="/tickets" className={linkClass}>
            פניות
          </NavLink>
          {isAdmin && (
            <>
              <NavLink to="/users" className={linkClass}>
                משתמשים
              </NavLink>
              <NavLink to="/outbox" className={linkClass}>
                תקלות שליחה
              </NavLink>
            </>
          )}
          {session && (
            <div className="ms-auto flex items-center gap-3">
              <span className="text-sm text-slate-600" data-testid="current-user">
                {session.user.name}
                <span className="ms-2 rounded border border-slate-300 px-2 py-0.5 text-xs font-medium text-slate-700">
                  {isAdmin ? 'מנהל' : 'נציג'}
                </span>
              </span>
              <Button variant="outline" size="sm" onClick={handleSignOut} disabled={signingOut}>
                {signingOut ? 'יוצא…' : 'יציאה'}
              </Button>
            </div>
          )}
        </nav>
        {config && (config.aiMode === 'mock' || config.mailMode === 'mock') && (
          <div className="mx-auto flex max-w-6xl flex-wrap gap-2 px-4 pb-2" data-testid="mock-banner">
            {config.mailMode === 'mock' && <MockBadge what="דוא״ל" />}
            {config.aiMode === 'mock' && <MockBadge what="AI" />}
          </div>
        )}
        {signOutError && <p className="mx-auto max-w-6xl px-4 pb-3 text-sm text-red-700">{signOutError}</p>}
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8">
        <Outlet />
      </main>
    </div>
  )
}
