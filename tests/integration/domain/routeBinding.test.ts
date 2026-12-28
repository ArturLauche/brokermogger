import { expect, it } from "vitest";
import { findPublishedTemplate } from "@/lib/db/repositories/catalog";
import {
  assertCurrentRecipient,
  assertCurrentTemplateInTx,
} from "@/lib/db/repositories/requestRoute";
import { recipientDigest } from "@/lib/requests/rendering";
import { importGermanyCatalogue } from "@/prisma/catalogue/germany";
import { backfillBrokerRoutes } from "@/scripts/backfill-broker-routes";
import { testPrisma as db } from "../../helpers/db";
import { workflowFixture } from "../../helpers/workflow";
import { TEST_DATABASE_URL } from "../../setup/integration-env";

async function boundLetter() {
  await workflowFixture({ brokerCount: 0 });
  const plan = await importGermanyCatalogue(db, TEST_DATABASE_URL);
  if (plan.status !== "eligible") throw new Error("Missing Germany preview");
  await importGermanyCatalogue(db, TEST_DATABASE_URL, plan);
  await backfillBrokerRoutes(db, { apply: true });
  const broker = await db.broker.update({
    where: { slug: "az-direct" },
    data: { isActive: true },
    include: {
      contactMethods: true,
      seedSources: true,
      jurisdictionCoverage: {
        include: {
          review: { include: { legalRuleVersion: { include: { legalRule: true } } } },
        },
      },
      requestRoutes: {
        include: {
          contactMethod: true,
          jurisdiction: true,
          legalRuleVersion: { include: { legalRule: true } },
        },
      },
    },
  });
  const route = broker.requestRoutes[0]!;
  return {
    broker,
    jurisdiction: route.jurisdiction,
    jurisdictionId: route.jurisdictionId,
    channel: route.channel,
    requestType: route.requestType,
    brokerRequestRouteId: route.id,
    brokerRequestRoute: route,
    destinationType: route.contactMethod!.type,
    destinationValue: route.contactMethod!.value,
  };
}

it("requires the actual bound, verified route and current legal evidence even to prepare", async () => {
  const request = await boundLetter();
  const route = request.brokerRequestRoute;
  const variables = { recipientDigest: recipientDigest(request) };
  expect(() => assertCurrentRecipient(request, variables, true)).not.toThrow();
  for (const broken of [
    null,
    { ...route, id: "different" },
    { ...route, deletedAt: new Date() },
    { ...route, legalRuleVersion: null },
    { ...route, contactMethod: null },
    ...[
      { id: "different" },
      { brokerId: "another" },
      { isVerified: false },
      { deletedAt: new Date() },
      { value: "" },
    ].map((patch) => ({
      ...route,
      contactMethod: { ...route.contactMethod!, ...patch },
    })),
  ]) {
    expect(() =>
      assertCurrentRecipient({ ...request, brokerRequestRoute: broken }, variables, true)
    ).toThrow(expect.objectContaining({ code: "BROKER_NOT_SENDABLE" }));
  }
  expect(() =>
    assertCurrentRecipient(
      {
        ...request,
        brokerRequestRoute: { ...route, matchingRequirements: { invalid: true } },
      },
      variables,
      true
    )
  ).toThrow(expect.objectContaining({ code: "VALIDATION_FAILED" }));
  const broker = {
    ...request.broker,
    jurisdictionCoverage: request.broker.jurisdictionCoverage.map((row) => ({
      ...row,
      review: null,
    })),
  };
  expect(() => assertCurrentRecipient({ ...request, broker }, variables, true)).toThrow(
    expect.objectContaining({ code: "BROKER_NOT_SENDABLE" })
  );
});

it("pins the initial letter and selects the two reminder publications independently", async () => {
  const request = await boundLetter();
  for (const [number, kind] of [
    [0, "SUPPRESSION"],
    [1, "FOLLOW_UP"],
    [2, "FINAL_REMINDER"],
  ] as const) {
    const effective = await findPublishedTemplate({
      requestType: kind,
      jurisdictionId: request.jurisdictionId,
      channel: request.channel,
      germanyPostalSuppressionPilot: number === 0,
    });
    expect(effective).not.toBeNull();
    const input = {
      followUpNumber: number,
      followUpKind: kind,
      templateVersionId: effective!.version.id,
    };
    await db.$transaction((tx) => assertCurrentTemplateInTx(tx, request, input));
    if (number === 0) {
      const wrong = { ...request.brokerRequestRoute, templateKey: "stale.key" };
      await expect(
        db.$transaction((tx) =>
          assertCurrentTemplateInTx(tx, { ...request, brokerRequestRoute: wrong }, input)
        )
      ).rejects.toMatchObject({ code: "CONFLICT" });
    }
    await expect(
      db.$transaction((tx) =>
        assertCurrentTemplateInTx(tx, { ...request, brokerRequestRoute: null }, input)
      )
    ).rejects.toMatchObject({ code: "BROKER_NOT_SENDABLE" });
  }
});
