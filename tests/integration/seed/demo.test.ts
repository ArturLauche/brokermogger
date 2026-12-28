import { describe, expect, it } from "vitest";
import { checkAvailability } from "@/app/availability/actions";
import {
  getInitialBrokerContext,
  suggestedRequestType,
} from "@/lib/db/repositories/catalog";
import { goalPath } from "@/lib/requests/goals";
import { installDemo, assertDemoTarget } from "@/prisma/seeds/demo";
import { DEMO_BROKERS } from "@/prisma/seeds/data/brokers";
import { testPrisma as db } from "../../helpers/db";

describe("opt-in Docker practice catalogue", () => {
  it("only accepts the private demo target and mock delivery", () => {
    const target = {
      DATABASE_URL:
        "postgresql://bm_demo:" + "a".repeat(64) + "@demo-db:5432/bm_demo?schema=public",
      APP_ENV: "development",
      APP_BASE_URL: "http://127.0.0.1:3100",
      AUTH_URL: "http://127.0.0.1:3100",
      EMAIL_PROVIDER: "mock",
      ALLOW_EXTERNAL_SENDING: false,
      STORAGE_BACKEND: "local",
      INSTANCE_ADMIN_EMAILS: "",
    } as const;
    expect(() => assertDemoTarget(target)).not.toThrow();
    for (const change of [
      { DATABASE_URL: target.DATABASE_URL + "&host=other" },
      { DATABASE_URL: target.DATABASE_URL.replace("demo-db", "elsewhere") },
      { APP_ENV: "production" as const },
      { EMAIL_PROVIDER: "resend" as const },
      { ALLOW_EXTERNAL_SENDING: true },
      { INSTANCE_ADMIN_EMAILS: "admin@example.invalid" },
    ]) {
      expect(() => assertDemoTarget({ ...target, ...change })).toThrow();
    }
  });

  it("creates only fictional, non-sending brokers with no accounts; a second run is read-only", async () => {
    expect(await installDemo(db)).toBe("installed");
    expect(await db.user.count()).toBe(0);
    expect(
      await db.broker.count({
        where: { isDemoData: true, productionSendingEnabled: false },
      })
    ).toBe(DEMO_BROKERS.length);
    const example = await db.broker.update({
      where: { slug: DEMO_BROKERS[0]!.slug },
      data: { legalName: "Example operator edit" },
    });
    await db.user.create({ data: { email: "demo@example.invalid" } });
    expect(await installDemo(db)).toBe("unchanged");
    expect(await db.broker.findUnique({ where: { id: example.id } })).toEqual(example);
    expect(await db.user.count()).toBe(1);
    expect(await db.outboundEmail.count()).toBe(0);
    await db.broker.update({ where: { id: example.id }, data: { isDemoData: false } });
    await expect(installDemo(db)).rejects.toThrow("non-empty");
    expect(await db.broker.findUnique({ where: { id: example.id } })).toMatchObject({
      isDemoData: false,
    });
  });

  it("rejects replaced identities and missing broker children, without repairing them", async () => {
    await installDemo(db);
    const setting = await db.systemSetting.findFirstOrThrow();
    await db.systemSetting.update({
      where: { key: setting.key },
      data: { key: "unrelated-setting" },
    });
    await expect(installDemo(db)).rejects.toThrow("incomplete");
    await db.systemSetting.update({
      where: { key: "unrelated-setting" },
      data: { key: setting.key },
    });

    const contact = await db.brokerContactMethod.findFirstOrThrow();
    await db.brokerContactMethod.update({
      where: { id: contact.id },
      data: { value: "unrelated@example.invalid" },
    });
    await expect(installDemo(db)).rejects.toThrow("incomplete");
    await db.brokerContactMethod.update({
      where: { id: contact.id },
      data: { value: contact.value, deletedAt: new Date() },
    });
    await expect(installDemo(db)).rejects.toThrow("incomplete");
    expect(
      (await db.brokerContactMethod.findUniqueOrThrow({ where: { id: contact.id } }))
        .deletedAt
    ).not.toBeNull();
    expect(await db.outboundEmail.count()).toBe(0);
  });

  it.each(["rule", "letter"] as const)(
    "refuses missing %s publications even with all parent rows",
    async (kind) => {
      await installDemo(db);
      const where = { status: "PUBLISHED" } as const;
      const data = { status: "SUPERSEDED" } as const;
      if (kind === "rule") await db.legalRuleVersion.updateMany({ where, data });
      else await db.requestTemplateVersion.updateMany({ where, data });
      await expect(installDemo(db)).rejects.toThrow("incomplete");
      expect(
        kind === "rule"
          ? await db.legalRuleVersion.count({ where })
          : await db.requestTemplateVersion.count({ where })
      ).toBe(0);
    }
  );

  it("advertises only fictional practice in the clean demo and only reviewed routes after explicit operator setup", async () => {
    await installDemo(db);
    const check = (area: string, type: string) => {
      const data = new FormData();
      data.set("area", area);
      data.set("type", type);
      return checkAvailability(null, data);
    };
    const demo = await check("DE", "DELETION");
    expect(demo).toMatchObject({ kind: "ready", practice: true, truncated: false });
    if (demo?.kind !== "ready") throw new Error("Missing practice catalogue");
    expect(demo.choices.every((choice) => choice.count === 0)).toBe(true);
    expect(await check("US-XX", "OPT_OUT")).toMatchObject({
      area: "US-XX",
      type: "OPT_OUT",
      kind: "unsupported",
      blockers: [{ code: "LOCATION_UNRESOLVED", severity: "blocking" }],
    });
    expect(await check("DE", "__proto__")).toBeNull();
    expect(goalPath("/onboarding", ["ACCESS", "OPT_OUT"], "practice")).toBe(
      "/onboarding"
    );
    expect(goalPath("/onboarding", "ACCESS", "practice")).toBe(
      "/onboarding?type=ACCESS&mode=practice"
    );
    const location = { countryCode: "US", region: "CA", residencyConfirmed: true };
    const initial = await getInitialBrokerContext(location, "current");
    expect(await suggestedRequestType(initial)).toBeUndefined();
    expect(await suggestedRequestType(initial, "practice")).toBeDefined();
    const reviewedAt = new Date();
    const sourceUrl = "https://example.org/review";
    const broker = await db.broker.create({
      data: {
        slug: "first-reviewed-route",
        legalName: "Synthetic broker",
        category: "PEOPLE_SEARCH",
        isDemoData: false,
        productionSendingEnabled: false,
        verificationStatus: "REQUEST_METHOD_VERIFIED",
        sourceUrl,
        lastVerifiedAt: reviewedAt,
        contactMethods: {
          create: {
            type: "WEB_FORM",
            value: "https://example.org/submit",
            isVerified: true,
            verifiedAt: reviewedAt,
            sourceUrl,
            verificationNote: "Synthetic verified portal.",
          },
        },
        jurisdictionCoverage: {
          create: {
            jurisdictionId: initial.resolved.jurisdiction.id,
            coverageType: "STATUTORY",
            supportedRequestTypes: ["OPT_OUT"],
          },
        },
      },
    });
    const result = await check("US-CA", "DELETION");
    if (result?.kind !== "ready") throw new Error("California catalogue unavailable");
    expect(result.type).toBe("DELETION");
    expect(result.choices.filter((x) => x.count > 0)).toEqual([
      {
        type: "OPT_OUT",
        count: 1,
        reviewDue: 0,
        channelCounts: { WEB_FORM: 1 },
        examples: [
          {
            name: "Synthetic broker",
            channel: "WEB_FORM",
            reviewDue: false,
            requirement: null,
          },
        ],
      },
    ]);
    expect(await suggestedRequestType(initial)).toBe("OPT_OUT");
    expect(JSON.stringify(result)).not.toContain("example.org");
    expect((await check("US-CA", "OPT_OUT"))?.kind).toBe("ready");
    await db.broker.update({ where: { id: broker.id }, data: { isActive: false } });
    expect(await suggestedRequestType(initial)).toBeUndefined();
    expect(await db.user.count()).toBe(0);
    expect(await db.userProfile.count()).toBe(0);
    expect(await db.removalRequest.count()).toBe(0);
    expect(await db.outboundEmail.count()).toBe(0);
  });

  it("does not backfill an operator database", async () => {
    await db.user.create({ data: { email: "existing@example.invalid" } });
    await expect(installDemo(db)).rejects.toThrow("non-empty");
    expect(await db.jurisdiction.count()).toBe(0);
  });
});
