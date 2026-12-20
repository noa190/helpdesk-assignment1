import { env } from "./env.js";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { prisma } from "./prisma.js";

// BETTER_AUTH_SECRET and BETTER_AUTH_URL are read from server/.env.
export const auth = betterAuth({
  database: prismaAdapter(prisma, { provider: "postgresql" }),
  // Better Auth rejects auth requests (sign-in, sign-out) from other origins.
  trustedOrigins: env.clientOrigins,
  emailAndPassword: {
    enabled: true,
    // No public sign-up: the admin is seeded and agents are created by an admin.
    disableSignUp: true,
    minPasswordLength: 8,
    maxPasswordLength: 128,
  },
  session: {
    // Database sessions only. With the cookie cache off, every request reads
    // the Session row, so sign-out and user deletion take effect at once.
    cookieCache: { enabled: false },
  },
  user: {
    // Name and email are changed only through the admin API (/api/users).
    changeEmail: { enabled: false },
    additionalFields: {
      // Server-owned: users can never set their own role.
      role: { type: ["ADMIN", "AGENT"], required: false, defaultValue: "AGENT", input: false },
    },
  },
  // Belt and braces next to disableSignUp: the endpoints that would let a
  // signed-in user change or delete their own account are switched off too.
  disabledPaths: ["/sign-up/email", "/update-user", "/delete-user", "/change-email"],
  advanced: {
    // Int auto-increment IDs, so Ticket/Message foreign keys stay Int.
    database: { generateId: "serial" },
  },
});

export type AuthSession = typeof auth.$Infer.Session;
