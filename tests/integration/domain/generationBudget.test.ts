import { describe, expect, it } from "vitest";
import { getGenerationBudget } from "@/lib/db/repositories/requestGeneration";
import { generateRequests } from "@/lib/requests/lifecycle";
import { testPrisma as db } from "../../helpers/db";
import { workflowFixture, workflowProfileFixture } from "../../helpers/workflow";

describe("advisory draft budget", () => {
  it("uses the owner override, charges a batch by size and reserves the final slot just once", async () => {
    const f = await workflowFixture({ brokerCount: 4 });
    await db.userQuota.create({
      data: { userId: f.user.id, requestsPerDay: 4, requestsPerMonth: 3 },
    });
    expect(await getGenerationBudget(f.actor)).toEqual({
      maximum: 3,
      daily: 4,
      monthly: 3,
      newAccount: false,
    });
    const make = (...indexes: number[]) =>
      generateRequests(f.actor, {
        ...f.input,
        brokerIds: indexes.map((index) => f.brokers[index]!.id),
      });
    await make(0, 1);
    expect(await getGenerationBudget(f.actor)).toEqual({
      maximum: 1,
      daily: 2,
      monthly: 1,
      newAccount: false,
    });
    await expect(make(2, 3)).rejects.toMatchObject({ code: "QUOTA_EXCEEDED" });
    expect(await db.removalRequest.count()).toBe(2);
    const results = await Promise.allSettled([make(2), make(3)]);
    expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(results.find((x) => x.status === "rejected")).toMatchObject({
      reason: { code: "QUOTA_EXCEEDED" },
    });
    expect(await getGenerationBudget(f.actor)).toEqual({
      maximum: 0,
      daily: 1,
      monthly: 0,
      newAccount: false,
    });
    // Soft-delete does not reclaim a fixed-window reservation.
    await db.removalRequest.updateMany({ data: { deletedAt: new Date() } });
    expect((await getGenerationBudget(f.actor)).maximum).toBe(0);
    const other = await workflowProfileFixture();
    expect((await getGenerationBudget(other.actor)).maximum).toBeGreaterThan(0);
  });
  it("applies the new account limit and the live rolling floor even without stored buckets", async () => {
    const f = await workflowFixture({ brokerCount: 6 });
    await db.user.update({ where: { id: f.user.id }, data: { createdAt: new Date() } });
    expect(await getGenerationBudget(f.actor)).toMatchObject({
      maximum: 5,
      newAccount: true,
    });
    await expect(generateRequests(f.actor, f.input)).rejects.toMatchObject({
      code: "QUOTA_EXCEEDED",
    });
    const created = await generateRequests(f.actor, {
      ...f.input,
      brokerIds: [f.brokers[0]!.id],
    });
    await db.rateLimitBucket.deleteMany({});
    await db.removalRequest.update({
      where: { id: created.requestIds[0]! },
      data: { createdAt: new Date(Date.now() - 3 * 86_400_000) },
    });
    await db.userQuota.create({
      data: { userId: f.user.id, requestsPerDay: 8, requestsPerMonth: 2 },
    });
    expect(await getGenerationBudget(f.actor)).toEqual({
      maximum: 1,
      daily: 8,
      monthly: 1,
      newAccount: true,
    });
  });
});
