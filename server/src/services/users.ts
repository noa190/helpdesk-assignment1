import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { auth } from "../lib/auth.js";
import { conflict, isUniqueViolation, notFound } from "../lib/errors.js";
import { recordAudit, userActor } from "./audit.js";

const email = z
  .string()
  .trim()
  .max(320)
  .pipe(z.email())
  .transform((v) => v.toLowerCase());
const name = z.string().trim().min(1).max(100);

/**
 * strict(): unknown fields such as "role" are rejected with 400. The role of a
 * new user is always AGENT, decided here on the server.
 */
export const createAgentSchema = z
  .object({ name, email, password: z.string().min(8).max(128) })
  .strict();

export const updateUserSchema = z
  .object({ name: name.optional(), email: email.optional() })
  .strict()
  .refine((v) => v.name !== undefined || v.email !== undefined, { message: "Send name or email" });

const publicUser = { id: true, name: true, email: true, role: true, createdAt: true, updatedAt: true } as const;

export function listUsers() {
  return prisma.user.findMany({ select: publicUser, orderBy: [{ role: "asc" }, { id: "asc" }] });
}

/**
 * Creates the user and its email/password login (Account row) in one
 * transaction, so a failure (for example a duplicate email) leaves nothing
 * behind. The password is hashed with Better Auth's own hasher, the same one
 * sign-in verifies against.
 */
export async function createAgent(input: z.output<typeof createAgentSchema>, adminId: number) {
  const ctx = await auth.$context;
  const passwordHash = await ctx.password.hash(input.password);
  try {
    return await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { name: input.name, email: input.email, role: "AGENT", emailVerified: true },
        select: publicUser,
      });
      await tx.account.create({
        data: { userId: user.id, providerId: "credential", accountId: String(user.id), password: passwordHash },
      });
      await recordAudit(tx, "USER_CREATED", userActor(adminId), null, { userId: user.id, role: "AGENT" });
      return user;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw conflict("A user with this email already exists.", "email_taken");
    throw error;
  }
}

export async function updateUser(id: number, input: z.output<typeof updateUserSchema>, adminId: number) {
  try {
    return await prisma.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({ where: { id }, select: publicUser });
      if (!existing) throw notFound("User not found");
      const user = await tx.user.update({ where: { id }, data: input, select: publicUser });
      await recordAudit(tx, "USER_UPDATED", userActor(adminId), null, {
        userId: id,
        fields: Object.keys(input),
      });
      return user;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw conflict("A user with this email already exists.", "email_taken");
    throw error;
  }
}

/**
 * Deletes a user and revokes all their sessions at once.
 * Refused (409) for: yourself, the last admin, and anyone whose name is on
 * ticket history (messages, drafts, audit events, assigned tickets), because
 * that history must be kept.
 */
export async function deleteUser(id: number, adminId: number) {
  if (id === adminId) throw conflict("You cannot delete your own account.", "cannot_delete_self");
  return prisma.$transaction(async (tx) => {
    // Lock the admin rows so two admins cannot delete each other at the same time.
    await tx.$queryRaw`SELECT id FROM "User" WHERE role = 'ADMIN' FOR UPDATE`;
    const user = await tx.user.findUnique({
      where: { id },
      select: {
        id: true,
        role: true,
        _count: {
          select: { sentMessages: true, auditEvents: true, createdDrafts: true, updatedDrafts: true, assignedTickets: true },
        },
      },
    });
    if (!user) throw notFound("User not found");
    if (user.role === "ADMIN") {
      const admins = await tx.user.count({ where: { role: "ADMIN" } });
      if (admins <= 1) throw conflict("The last admin cannot be deleted.", "last_admin");
    }
    const history = user._count;
    if (Object.values(history).some((count) => count > 0)) {
      throw conflict(
        "This user has ticket history (replies, drafts, activity or assigned tickets) that must be kept, so the account cannot be deleted.",
        "user_has_history",
        history,
      );
    }
    const sessions = await tx.session.deleteMany({ where: { userId: id } });
    await tx.account.deleteMany({ where: { userId: id } });
    await tx.user.delete({ where: { id } });
    await recordAudit(tx, "USER_DELETED", userActor(adminId), null, { userId: id, revokedSessions: sessions.count });
    return { deleted: true, revokedSessions: sessions.count };
  });
}
