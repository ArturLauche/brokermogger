/** The narrow database adapter for this instance's email-only Auth.js contract. */
import { randomUUID } from "node:crypto";
import type { Adapter } from "@auth/core/adapters";

import { AppError } from "@/lib/core/errors";
import { prisma } from "@/lib/db/client";
import {
  accountEmailIndex,
  encryptedAccountEmail,
  readAccountEmail,
  verificationEmailIndex,
} from "@/lib/security/accountEmail";
import { hashSessionToken } from "@/lib/security/crypto";

/** True when Prisma reports that no row matched a delete/update. */
function isMissingRowError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2025"
  );
}

export function createAuthAdapter(): Adapter {
  return {
    async createUser(input) {
      const id = randomUUID();
      const row = await prisma.user.create({
        data: {
          id,
          ...encryptedAccountEmail(id, input.email),
          emailVerified: input.emailVerified,
          name: input.name ?? null,
          image: null,
        },
      });
      return readAccountEmail(row);
    },
    async getUser(id) {
      const row = await prisma.user.findUnique({ where: { id } });
      return row ? readAccountEmail(row) : null;
    },
    async getUserByEmail(email) {
      const row = await prisma.user.findFirst({
        where: {
          OR: [
            { emailBi: accountEmailIndex(email) },
            {
              emailEnc: null,
              email: { equals: email.trim().toLowerCase(), mode: "insensitive" },
            },
          ],
        },
      });
      return row ? readAccountEmail(row) : null;
    },
    async updateUser(input) {
      const row = await prisma.user.update({
        where: { id: input.id },
        data: {
          ...(input.email ? encryptedAccountEmail(input.id, input.email) : {}),
          ...(input.emailVerified !== undefined
            ? { emailVerified: input.emailVerified }
            : {}),
          ...(input.name !== undefined ? { name: input.name } : {}),
        },
      });
      return readAccountEmail(row);
    },
    async createSession(input) {
      return prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT 1 FROM "User" WHERE "id" = ${input.userId} FOR UPDATE`;
        const active = await tx.user.findFirst({
          where: {
            id: input.userId,
            status: "ACTIVE",
            deletionRequestedAt: null,
            deletedAt: null,
          },
          select: { id: true },
        });
        if (!active)
          throw new AppError({
            code: "FORBIDDEN",
            message: "This account is not active.",
          });
        // Only the keyed digest is persisted; the raw token stays in the cookie.
        // Auth.js sets the cookie from the returned sessionToken, so the raw
        // value is handed back here while the row stores the hash.
        const row = await tx.session.create({
          data: { ...input, sessionToken: hashSessionToken(input.sessionToken) },
        });
        return { ...row, sessionToken: input.sessionToken };
      });
    },
    async getSessionAndUser(sessionToken) {
      const activeUser = {
        status: "ACTIVE",
        deletionRequestedAt: null,
        deletedAt: null,
      } as const;
      const find = (storedToken: string) =>
        prisma.session.findFirst({
          where: {
            sessionToken: storedToken,
            expires: { gt: new Date() },
            user: activeUser,
          },
          include: { user: true },
        });
      const hashed = hashSessionToken(sessionToken);
      let row = await find(hashed);
      if (!row) {
        // Legacy plaintext rows stay usable during the additive upgrade window
        // and are re-hashed on first use, so no session is lost at upgrade.
        const legacy = await find(sessionToken);
        if (!legacy) return null;
        await prisma.session.updateMany({
          where: { id: legacy.id, sessionToken },
          data: { sessionToken: hashed },
        });
        row = legacy;
      }
      const { user, ...session } = row;
      return {
        user: readAccountEmail(user),
        session: { ...session, sessionToken },
      };
    },
    async updateSession(input) {
      const activeUser = {
        status: "ACTIVE",
        deletionRequestedAt: null,
        deletedAt: null,
      } as const;
      const hashed = hashSessionToken(input.sessionToken);
      const data = { ...(input.expires ? { expires: input.expires } : {}) };
      let changed = await prisma.session.updateMany({
        where: { sessionToken: hashed, user: activeUser },
        data,
      });
      if (changed.count === 0) {
        // Legacy plaintext row: re-hash it while applying the expiry update.
        changed = await prisma.session.updateMany({
          where: { sessionToken: input.sessionToken, user: activeUser },
          data: { ...data, sessionToken: hashed },
        });
      }
      if (changed.count === 0) return null;
      const row = await prisma.session.findUnique({
        where: { sessionToken: hashed },
      });
      return row ? { ...row, sessionToken: input.sessionToken } : null;
    },
    async deleteSession(sessionToken) {
      const hashed = hashSessionToken(sessionToken);
      try {
        // Auth.js passes this row to the sign-out audit event.
        const row = await prisma.session.delete({ where: { sessionToken: hashed } });
        return { ...row, sessionToken };
      } catch (error) {
        if (!isMissingRowError(error)) throw error;
        try {
          // Legacy plaintext row during the additive upgrade window.
          const row = await prisma.session.delete({ where: { sessionToken } });
          return { ...row, sessionToken };
        } catch (legacyError) {
          if (isMissingRowError(legacyError)) return null;
          throw legacyError;
        }
      }
    },
    async createVerificationToken(input) {
      await prisma.verificationToken.create({
        data: { ...input, identifier: verificationEmailIndex(input.identifier) },
      });
      return input;
    },
    async useVerificationToken(input) {
      if (
        typeof input.identifier !== "string" ||
        !input.identifier.trim() ||
        typeof input.token !== "string" ||
        !input.token
      ) {
        return null;
      }
      // Legacy plaintext tokens remain usable during the additive upgrade window.
      const identifiers = [
        verificationEmailIndex(input.identifier),
        input.identifier.toLowerCase(),
      ];
      for (const identifier of identifiers) {
        try {
          const token = await prisma.verificationToken.delete({
            where: { identifier_token: { identifier, token: input.token } },
          });
          return {
            identifier: input.identifier,
            token: token.token,
            expires: token.expires,
          };
        } catch (error) {
          if (
            typeof error !== "object" ||
            error === null ||
            !("code" in error) ||
            error.code !== "P2025"
          )
            throw error;
        }
      }
      return null;
    },
  };
}
