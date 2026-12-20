import { useState } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router'
import { signOut, useSession } from '../lib/auth-client.ts'

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `rounded-md px-3 py-2 text-sm font-medium ${
    isActive ? 'text-indigo-700 underline decoration-2 underline-offset-8' : 'text-slate-700 hover:text-indigo-700'
  }`

export default function Layout() {
  const { data: session } = useSession()
  const navigate = useNavigate()
  const [signingOut, setSigningOut] = useState(false)
  const [signOutError, setSignOutError] = useState<string | null>(null)

  async function handleSignOut() {
    setSigningOut(true)
    setSignOutError(null)
    try {
      const { error } = await signOut()
      if (error) {
        setSignOutError(error.message || 'Sign-out failed.')
        return
      }
      navigate('/login', { replace: true })
    } catch {
      setSignOutError('Could not reach the server.')
    } finally {
      setSigningOut(false)
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <nav className="mx-auto flex max-w-4xl flex-wrap items-center gap-2 px-4 py-3">
          <span className="mr-4 text-lg font-bold text-indigo-700">Helpdesk</span>
          <NavLink to="/" end className={linkClass}>
            Home
          </NavLink>
          <NavLink to="/db-check" className={linkClass}>
            Database check
          </NavLink>
          {session?.user.role === 'ADMIN' && (
            <NavLink to="/users" className={linkClass}>
              Users
            </NavLink>
          )}
          {session && (
            <div className="ml-auto flex items-center gap-3">
              <span className="text-sm text-slate-600">
                {session.user.name}
                {session.user.role && (
                  <span className="ml-2 rounded border border-slate-300 px-2 py-0.5 text-xs font-medium text-slate-700">
                    {session.user.role === 'ADMIN' ? 'Admin' : 'Agent'}
                  </span>
                )}
              </span>
              <button
                type="button"
                onClick={handleSignOut}
                disabled={signingOut}
                className="rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                {signingOut ? 'Signing out…' : 'Sign out'}
              </button>
            </div>
          )}
        </nav>
        {signOutError && (
          <p className="mx-auto max-w-4xl px-4 pb-3 text-sm text-red-700">{signOutError}</p>
        )}
      </header>
      <main className="mx-auto max-w-4xl px-4 py-8">
        <Outlet />
      </main>
    </div>
  )
}
