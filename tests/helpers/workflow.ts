import { randomUUID } from "node:crypto";

import { saveOnboardingRecord } from "@/lib/db/repositories/onboarding";
import { seedJurisdictions } from "@/prisma/seeds/jurisdictions";
import { seedLegalRules } from "@/prisma/seeds/legalRules";
import { seedRequestTemplates } from "@/prisma/seeds/templates";

import { testActor } from "./actor";
import { testPrisma } from "./db";

export async function workflowProfileFixture() {
  const user = await testPrisma.user.create({
    data: { email: `${randomUUID()}@example.org`, createdAt: new Date("2025-01-01") },
  });
  const actor = testActor(user.id);
  const setup = await saveOnboardingRecord(actor, {
    profileId: null,
    complete: true,
    identifiers: [],
    profile: {
      displayName: "My profile",
      legalName: "Alex Sample",
      countryCode: "DE",
      region: null,
      residencyConfirmed: true,
      contactEmail: "alex@example.org",
    },
  });
  const profile = await testPrisma.userProfile.findUniqueOrThrow({
    where: { id: setup.profileId },
  });
  return { user, actor, profile };
}

/** Use shipped catalogue data for the German profile and any other packs the test needs. */
export async function workflowFixture({
  brokerCount = 1,
  catalogue = ["DE"],
}: {
  brokerCount?: number;
  catalogue?: readonly string[] | "all";
} = {}) {
  const jurisdictionCodes = catalogue === "all" ? undefined : catalogue;
  await seedJurisdictions(testPrisma, jurisdictionCodes);
  await seedLegalRules(testPrisma, jurisdictionCodes);
  await seedRequestTemplates(testPrisma, jurisdictionCodes);
  const { user, actor, profile } = await workflowProfileFixture();
  const identifier = await testPrisma.profileIdentifier.findFirstOrThrow({
    where: { profileId: profile.id, type: "EMAIL", isPrimary: true },
  });
  const jurisdiction = await testPrisma.jurisdiction.findFirstOrThrow({
    where: { countryCode: "DE" },
  });
  const brokers = [];
  for (let index = 0; index < brokerCount; index += 1) {
    brokers.push(
      await testPrisma.broker.create({
        data: {
          slug: `workflow-${randomUUID()}`,
          legalName: `Example broker ${index + 1}`,
          category: "PEOPLE_SEARCH",
          isDemoData: true,
          productionSendingEnabled: false,
          contactMethods: {
            create: {
              type: "EMAIL",
              value: "privacy@example.org",
              isPreferred: true,
              isVerified: false,
            },
          },
          jurisdictionCoverage: { create: { jurisdictionId: jurisdiction.id } },
        },
      })
    );
  }
  return {
    user,
    actor,
    profile,
    identifier,
    brokers,
    input: {
      profileId: profile.id,
      brokerIds: brokers.map((broker) => broker.id),
      identifierIds: [identifier.id],
      requestType: "DELETION" as const,
    },
  };
}
