// Base URL of the Express server. Override with VITE_API_URL in client/.env.
export const API_URL: string = import.meta.env.VITE_API_URL ?? 'http://localhost:3000'

/** An error response from the server: { error, code, details }. */
export class ApiError extends Error {
  readonly status: number
  readonly code?: string
  readonly details?: unknown

  constructor(status: number, message: string, code?: string, details?: unknown) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
}

type RequestOptions = Omit<RequestInit, 'body'> & { body?: unknown }

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { body, headers, ...init } = options
  let response: Response
  try {
    // credentials: "include" sends the session cookie to the server.
    response = await fetch(`${API_URL}${path}`, {
      credentials: 'include',
      ...init,
      headers: body === undefined ? headers : { 'Content-Type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, 'אין חיבור לשרת. ודאו שהשרת פועל.', 'network')
  }
  const text = await response.text()
  const data: unknown = text ? JSON.parse(text) : null
  if (!response.ok) {
    const err = (data ?? {}) as { error?: string; code?: string; details?: unknown }
    throw new ApiError(response.status, err.error ?? `${response.status} ${response.statusText}`, err.code, err.details)
  }
  return data as T
}
