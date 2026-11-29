import { useState } from 'react'
import { apiRequest } from '../api.ts'

interface TicketSnapshot {
  id: number
  subject: string
  customerEmail: string
  status: string
  createdAt?: string
}

interface DbCheckResponse {
  database: string
  written: TicketSnapshot
  readBack: TicketSnapshot | null
  matches: boolean
  totalTickets: number
}

type State =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ok'; data: DbCheckResponse }

export default function DbCheckPage() {
  const [state, setState] = useState<State>({ kind: 'idle' })

  async function runCheck() {
    setState({ kind: 'loading' })
    try {
      const data = await apiRequest<DbCheckResponse>('/api/db-check', { method: 'POST' })
      setState({ kind: 'ok', data })
    } catch (error: unknown) {
      setState({ kind: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  return (
    <section className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Database connection check</h1>
        <p className="mt-2 text-slate-600">
          Saves a synthetic ticket in PostgreSQL through Prisma, then reads it back.
        </p>
      </div>

      <button
        type="button"
        onClick={runCheck}
        disabled={state.kind === 'loading'}
        className="rounded-md bg-indigo-600 px-4 py-2 font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
      >
        {state.kind === 'loading' ? 'Running…' : 'Write and read a test ticket'}
      </button>

      {state.kind === 'error' && (
        <p className="rounded-md bg-red-50 p-3 text-red-700">Check failed: {state.message}</p>
      )}

      {state.kind === 'ok' && (
        <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          <p className={state.data.matches ? 'font-semibold text-green-700' : 'font-semibold text-red-700'}>
            {state.data.matches ? '✔ Write and read succeeded' : '✘ The record read back does not match'}
          </p>
          <p className="text-sm text-slate-600">
            Database: <code>{state.data.database}</code> · Tickets in table: {state.data.totalTickets}
          </p>
          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <h3 className="font-medium">Written</h3>
              <pre className="overflow-x-auto rounded bg-slate-100 p-3 text-xs">
                {JSON.stringify(state.data.written, null, 2)}
              </pre>
            </div>
            <div>
              <h3 className="font-medium">Read back</h3>
              <pre className="overflow-x-auto rounded bg-slate-100 p-3 text-xs">
                {JSON.stringify(state.data.readBack, null, 2)}
              </pre>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
