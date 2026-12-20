import { createAuthClient } from 'better-auth/react'
import { inferAdditionalFields } from 'better-auth/client/plugins'
import { API_URL } from '../api.ts'
// Type only: erased at build time, so no server code reaches the browser.
import type { auth } from '../../../server/src/lib/auth.ts'

// Talks to the Better Auth endpoints on the Express server (/api/auth/*).
// Requests send the session cookie (credentials: "include" is the default).
export const authClient = createAuthClient({
  baseURL: API_URL,
  plugins: [
    // Reads user.additionalFields from the server's auth config, so
    // session.user.role is typed without repeating the field here.
    inferAdditionalFields<typeof auth>(),
  ],
})

export const { useSession, signIn, signOut } = authClient
