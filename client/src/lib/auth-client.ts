import { createAuthClient } from 'better-auth/react'
import { inferAdditionalFields } from 'better-auth/client/plugins'
import { API_URL } from '../api.ts'

// Talks to the Better Auth endpoints on the Express server (/api/auth/*).
// Requests send the session cookie (credentials: "include" is the default).
export const authClient = createAuthClient({
  baseURL: API_URL,
  plugins: [
    // Mirrors the server's user.additionalFields so session.user.role is typed.
    inferAdditionalFields({
      user: { role: { type: ['ADMIN', 'AGENT'], required: false, input: false } },
    }),
  ],
})

export const { useSession, signIn, signOut } = authClient
