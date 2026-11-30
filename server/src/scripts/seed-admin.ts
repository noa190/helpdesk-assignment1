// Creates the admin user from ADMIN_EMAIL / ADMIN_PASSWORD / ADMIN_NAME in
// server/.env. Does nothing if a user with that email already exists.
// Public sign-up is disabled, so this goes through Better Auth's internal
// adapter, which hashes the password the same way sign-in verifies it.
import { auth } from "../lib/auth.js";
import { prisma } from "../lib/prisma.js";

const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
const password = process.env.ADMIN_PASSWORD;
const name = process.env.ADMIN_NAME?.trim() || "Admin";

async function main() {
  if (!email || !password) {
    throw new Error("Set ADMIN_EMAIL and ADMIN_PASSWORD in server/.env.");
  }
  if (password.length < 8) {
    throw new Error("ADMIN_PASSWORD must be at least 8 characters.");
  }

  const ctx = await auth.$context;
  if (await ctx.internalAdapter.findUserByEmail(email)) {
    console.log(`Admin ${email} already exists. Nothing to do.`);
    return;
  }

  const user = await ctx.internalAdapter.createUser(
    { email, name, emailVerified: true, role: "ADMIN" },
    { method: "admin" },
  );
  await ctx.internalAdapter.linkAccount({
    userId: user.id,
    providerId: "credential",
    accountId: user.id,
    password: await ctx.password.hash(password),
  });
  console.log(`Created admin ${email} (id ${user.id}).`);
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
