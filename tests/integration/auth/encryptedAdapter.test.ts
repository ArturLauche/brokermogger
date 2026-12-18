import { describe, expect, it } from "vitest";

import { createAuthAdapter } from "@/lib/db/repositories/authAdapter";
import { findSessionIdByToken } from "@/lib/db/repositories/users";
import { hashSessionToken } from "@/lib/security/crypto";
import { testPrisma } from "../../helpers/db";

describe("encrypted Auth.js adapter", () => {
  const adapter = createAuthAdapter();
  const userInput = {
    id: "ignored",
    email: "Private@Example.ORG",
    emailVerified: null,
    role: "USER" as const,
    status: "ACTIVE" as const,
  };

  it("preserves the user/session contract without persisting the login address", async () => {
    const user = await adapter.createUser!(userInput);
    const stored = await testPrisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(user.email).toBe("private@example.org");
    expect(stored.email).toMatch(/@account.invalid$/);
    expect(JSON.stringify(stored)).not.toContain("private@example.org");
    expect((await adapter.getUserByEmail!("PRIVATE@example.org"))?.id).toBe(user.id);
    await adapter.createSession!({
      userId: user.id,
      sessionToken: "test-private-session",
      expires: new Date(Date.now() + 60_000),
    });
    const session = await adapter.getSessionAndUser!("test-private-session");
    expect(session?.user.email).toBe("private@example.org");
    expect(await adapter.deleteSession!("test-private-session")).toMatchObject({
      userId: user.id,
    });
    expect(await adapter.deleteSession!("test-private-session")).toBeNull();
    expect(await adapter.getSessionAndUser!("test-private-session")).toBeNull();
  });

  it("stores only blind indexes for magic-link identities and consumes tokens once", async () => {
    const input = {
      identifier: "private@example.org",
      token: "synthetic-token-hash",
      expires: new Date(Date.now() + 60_000),
    };
    expect(await adapter.createVerificationToken!(input)).toEqual(input);
    expect(JSON.stringify(await testPrisma.verificationToken.findMany())).not.toContain(
      input.identifier
    );
    const results = await Promise.all([
      adapter.useVerificationToken!(input),
      adapter.useVerificationToken!(input),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(results.find(Boolean)).toEqual(input);
  });

  it("blocks both existing and new sessions immediately when deletion is pending", async () => {
    const user = await adapter.createUser!(userInput);
    const session = {
      userId: user.id,
      sessionToken: "to-be-revoked",
      expires: new Date(Date.now() + 60_000),
    };
    await adapter.createSession!(session);
    await testPrisma.user.update({
      where: { id: user.id },
      data: { deletionRequestedAt: new Date(), status: "PENDING_DELETION" },
    });
    expect(await adapter.getSessionAndUser!(session.sessionToken)).toBeNull();
    await expect(
      adapter.createSession!({ ...session, sessionToken: "refused" })
    ).rejects.toThrow();
  });

  it("persists only a keyed digest of the session token, never the raw cookie value", async () => {
    const user = await adapter.createUser!(userInput);
    const rawToken = "raw-cookie-token-that-must-not-be-stored";
    const created = await adapter.createSession!({
      userId: user.id,
      sessionToken: rawToken,
      expires: new Date(Date.now() + 60_000),
    });
    // Auth.js sets the cookie from the returned sessionToken: it must stay raw.
    expect(created.sessionToken).toBe(rawToken);

    const stored = await testPrisma.session.findFirstOrThrow({
      where: { userId: user.id },
    });
    expect(stored.sessionToken).not.toBe(rawToken);
    expect(stored.sessionToken).toBe(hashSessionToken(rawToken));
    expect(JSON.stringify(stored)).not.toContain(rawToken);

    // The raw cookie value still resolves the session and is handed back raw.
    const resolved = await adapter.getSessionAndUser!(rawToken);
    expect(resolved?.user.id).toBe(user.id);
    expect(resolved?.session.sessionToken).toBe(rawToken);
    expect(await findSessionIdByToken(rawToken)).toBe(stored.id);

    // Expiry updates and sign-out keep working against the digest.
    const newExpires = new Date(Date.now() + 120_000);
    const updated = await adapter.updateSession!({
      sessionToken: rawToken,
      expires: newExpires,
    });
    expect(updated?.expires).toEqual(newExpires);
    expect(updated?.sessionToken).toBe(rawToken);
    expect(
      (await testPrisma.session.findUniqueOrThrow({ where: { id: stored.id } }))
        .sessionToken
    ).toBe(hashSessionToken(rawToken));
    expect(await adapter.deleteSession!(rawToken)).toMatchObject({ userId: user.id });
    expect(await adapter.getSessionAndUser!(rawToken)).toBeNull();
  });

  it("keeps legacy plaintext sessions usable and re-hashes them on first use", async () => {
    const user = await adapter.createUser!(userInput);
    const legacyToken = "legacy-plaintext-session-token";
    const legacy = await testPrisma.session.create({
      data: {
        userId: user.id,
        sessionToken: legacyToken,
        expires: new Date(Date.now() + 60_000),
      },
    });

    // Read path: resolves, then upgrades the stored row to the digest.
    const resolved = await adapter.getSessionAndUser!(legacyToken);
    expect(resolved?.user.id).toBe(user.id);
    expect(resolved?.session.sessionToken).toBe(legacyToken);
    expect(
      (await testPrisma.session.findUniqueOrThrow({ where: { id: legacy.id } }))
        .sessionToken
    ).toBe(hashSessionToken(legacyToken));
    expect(await findSessionIdByToken(legacyToken)).toBe(legacy.id);

    // A second legacy row exercises the update and delete fallbacks.
    const second = await testPrisma.session.create({
      data: {
        userId: user.id,
        sessionToken: "legacy-second-token",
        expires: new Date(Date.now() + 60_000),
      },
    });
    const newExpires = new Date(Date.now() + 120_000);
    const updated = await adapter.updateSession!({
      sessionToken: "legacy-second-token",
      expires: newExpires,
    });
    expect(updated?.expires).toEqual(newExpires);
    expect(
      (await testPrisma.session.findUniqueOrThrow({ where: { id: second.id } }))
        .sessionToken
    ).toBe(hashSessionToken("legacy-second-token"));
    expect(await adapter.deleteSession!("legacy-second-token")).toMatchObject({
      id: second.id,
    });
    expect(await adapter.deleteSession!("legacy-second-token")).toBeNull();
  });
});
