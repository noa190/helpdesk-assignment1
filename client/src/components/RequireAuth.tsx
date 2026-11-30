import { Navigate, Outlet, useLocation } from 'react-router'
import { useSession } from '../lib/auth-client.ts'

// Renders the child routes only for a signed-in user. Otherwise redirects to
// /login and remembers the page the user wanted, so login can send them back.
export default function RequireAuth() {
  const { data: session, isPending, error, refetch } = useSession()
  const location = useLocation()

  if (isPending) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-slate-500">
        Checking your session…
      </div>
    )
  }

  if (error) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-slate-50">
        <p className="rounded-md bg-red-50 p-3 text-red-700">
          Could not check your session: {error.message || error.statusText}. Is the server running?
        </p>
        <button
          type="button"
          onClick={() => void refetch()}
          className="rounded-md bg-indigo-600 px-4 py-2 font-medium text-white hover:bg-indigo-700"
        >
          Try again
        </button>
      </div>
    )
  }

  if (!session) {
    const from = location.pathname + location.search
    return <Navigate to="/login" replace state={{ from }} />
  }

  return <Outlet />
}
