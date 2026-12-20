import { Navigate, Outlet } from 'react-router'
import { useSession } from '../lib/auth-client.ts'

// Renders the child routes only for admins; everyone else goes to the home page.
// Must be nested inside RequireAuth, which handles the loading, error and
// signed-out states. This only hides the UI: admin API endpoints must also
// check the role on the server.
export default function RequireAdmin() {
  const { data: session } = useSession()

  if (session?.user.role !== 'ADMIN') {
    return <Navigate to="/" replace />
  }

  return <Outlet />
}
