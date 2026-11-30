// Base URL of the Express server. Override with VITE_API_URL in client/.env.
export const API_URL: string = import.meta.env.VITE_API_URL ?? 'http://localhost:3000'

export async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  // credentials: "include" sends the session cookie to the server.
  const response = await fetch(`${API_URL}${path}`, { credentials: 'include', ...init })
  if (!response.ok) {
    throw new Error(`Server responded with ${response.status} ${response.statusText}`)
  }
  return (await response.json()) as T
}
