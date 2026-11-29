import { useEffect, useState } from 'react'
import { API_URL, apiRequest } from '../api.ts'

interface HealthResponse {
  status: string
  message: string
  time: string
}

type State =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ok'; data: HealthResponse }

export default function HomePage() {
  const [state, setState] = useState<State>({ kind: 'loading' })

  useEffect(() => {
    apiRequest<HealthResponse>('/api/health')
      .then((data) => setState({ kind: 'ok', data }))
      .catch((error: unknown) =>
        setState({ kind: 'error', message: error instanceof Error ? error.message : String(error) }),
      )
  }, [])

  return (
    <section className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold">AI-Powered Support Ticket System</h1>
        <p className="mt-2 text-slate-600">
          Phase 1: project setup. React client, Express server and PostgreSQL with Prisma.
        </p>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-lg font-semibold">Server status</h2>
        <p className="text-sm text-slate-500">GET {API_URL}/api/health</p>

        {state.kind === 'loading' && <p className="mt-3 text-slate-500">Contacting the server…</p>}

        {state.kind === 'error' && (
          <p className="mt-3 rounded-md bg-red-50 p-3 text-red-700">
            Could not reach the server: {state.message}. Is it running on port 3000?
          </p>
        )}

        {state.kind === 'ok' && (
          <div className="mt-3 rounded-md bg-green-50 p-3 text-green-800">
            <p className="font-medium">{state.data.message}</p>
            <p className="text-sm">
              Status: {state.data.status} · Server time: {new Date(state.data.time).toLocaleString()}
            </p>
          </div>
        )}
      </div>
    </section>
  )
}
