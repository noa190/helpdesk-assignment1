import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { prisma } from "./prisma.js";

// BETTER_AUTH_SECRET and BETTER_AUTH_URL are read from server/.env.
export const auth = betterAuth({
  database: prismaAdapter(prisma, { provider: "postgresql" }),
  // Lets the React dev server call the auth endpoints with cookies.
  trustedOrigins: [process.env.CLIENT_ORIGIN ?? "http://localhost:5173"],
  emailAndPassword: {
    enabled: true,
    // No public sign-up: the admin is seeded and agents are created by an admin.
    disableSignUp: true,
  },
  user: {
    additionalFields: {
      // Server-owned: users can never set their own role.
      role: { type: ["ADMIN", "AGENT"], required: false, defaultValue: "AGENT", input: false },
    },
  },
  advanced: {
    // Int auto-increment IDs, so Ticket/Message foreign keys stay Int.
    database: { generateId: "serial" },
  },
});

export type AuthSession = typeof auth.$Infer.Session;
