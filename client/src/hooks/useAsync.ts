import { useCallback, useEffect, useState } from 'react'

export type AsyncState<T> =
  | { kind: 'loading' }
  | { kind: 'error'; error: unknown }
  | { kind: 'ok'; data: T }

/** Loads data when deps change; reload() fetches again without clearing the screen. */
export function useAsync<T>(load: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<AsyncState<T>>({ kind: 'loading' })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(load, deps)

  const reload = useCallback(async () => {
    try {
      const data = await run()
      setState({ kind: 'ok', data })
    } catch (error) {
      setState({ kind: 'error', error })
    }
  }, [run])

  useEffect(() => {
    let active = true
    setState({ kind: 'loading' })
    run().then(
      (data) => active && setState({ kind: 'ok', data }),
      (error: unknown) => active && setState({ kind: 'error', error }),
    )
    return () => {
      active = false
    }
  }, [run])

  return { state, reload }
}
