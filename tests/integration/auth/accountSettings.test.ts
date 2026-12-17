import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import {
  getOwnedAccount,
  markAccountDeletionRequested,
} from "@/lib/db/repositories/account";
import { countActiveSessions } from "@/lib/db/repositories/users";
import { testActor } from "../../helpers/actor";
import { testPrisma as db } from "../../helpers/db";

it("shows only current sessions and the fields needed for account settings", async () => {
  const owner = await db.user.create({
    data: { email: "account-settings@example.org", name: "Workspace" },
  });
  const other = await db.user.create({ data: { email: "other-settings@example.org" } });
  const actor = testActor(owner.id);
  const now = Date.now();
  const active = randomUUID();
  await db.session.createMany({
    data: [
      {
        id: active,
        userId: owner.id,
        expires: new Date(now + 60000),
        sessionToken: randomUUID(),
      },
      {
        id: randomUUID(),
        userId: owner.id,
        expires: new Date(now - 60000),
        sessionToken: randomUUID(),
      },
      {
        id: randomUUID(),
        userId: other.id,
        expires: new Date(now + 60000),
        sessionToken: randomUUID(),
      },
    ],
  });
  const result = await getOwnedAccount(actor);
  expect.soft(result.sessions).toHaveLength(await countActiveSessions(owner.id));
  expect.soft(result.sessions.map((row) => row.id)).toEqual([active]);
  expect.soft(Object.keys(result).sort()).toEqual(["name", "sessions", "timezone"]);
  expect
    .soft(Object.keys(result.sessions[0]!).sort())
    .toEqual(["createdAt", "expires", "id"]);
  await markAccountDeletionRequested(actor);
  await expect(getOwnedAccount(actor)).rejects.toMatchObject({ code: "NOT_FOUND" });
});
