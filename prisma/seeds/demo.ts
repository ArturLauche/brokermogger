import type { Prisma, PrismaClient, PublicationStatus } from "@prisma/client";
import type { env } from "@/lib/config/env";
import { ALL_SETTINGS } from "@/lib/config/systemSettings";
import { seedBrokers } from "./brokers";
import { DEMO_BROKERS } from "./data/brokers";
import { JURISDICTIONS } from "./data/jurisdictions";
import { LEGAL_RULES } from "./data/legal-rules";
import { REQUEST_TEMPLATES } from "./data/templates";
import { seedJurisdictions } from "./jurisdictions";
import { seedLegalRules } from "./legalRules";
import { seedSystemSettings } from "./settings";
import { seedRequestTemplates } from "./templates";

export function assertDemoTarget(
  config: Pick<
    typeof env,
    | "DATABASE_URL"
    | "APP_ENV"
    | "APP_BASE_URL"
    | "AUTH_URL"
    | "EMAIL_PROVIDER"
    | "ALLOW_EXTERNAL_SENDING"
    | "STORAGE_BACKEND"
    | "INSTANCE_ADMIN_EMAILS"
  >
) {
  if (
    !/^postgresql:\/\/bm_demo:[a-f0-9]{64}@demo-db:5432\/bm_demo\?schema=public$/.test(
      config.DATABASE_URL
    ) ||
    config.APP_ENV !== "development" ||
    config.APP_BASE_URL !== "http://127.0.0.1:3100" ||
    config.AUTH_URL !== config.APP_BASE_URL ||
    config.EMAIL_PROVIDER !== "mock" ||
    config.ALLOW_EXTERNAL_SENDING ||
    config.STORAGE_BACKEND !== "local" ||
    config.INSTANCE_ADMIN_EMAILS.length
  )
    throw new Error("Not the isolated synthetic demo.");
}

// A seed publication can legitimately have been superseded. Do not compare
// editable text, but require each original version and a published successor
// where the demo shipped a publication. Future-law drafts need no activation.
type Version = { version: number; status: PublicationStatus };

function hasVersions(actual: Version[], required: Version[]) {
  return required.every((seed) =>
    actual.some(
      (row) =>
        row.version === seed.version &&
        (seed.status !== "PUBLISHED" ||
          row.status === "PUBLISHED" ||
          (row.status === "SUPERSEDED" &&
            actual.some(
              (later) => later.version > row.version && later.status === "PUBLISHED"
            )))
    )
  );
}

async function hasDemoContents(tx: Prisma.TransactionClient) {
  const versions = { select: { version: true, status: true } };
  const jurisdiction = { select: { code: true } };
  const [locations, settings, rules, templates, brokers] = await Promise.all([
    tx.jurisdiction.count({
      where: { code: { in: JURISDICTIONS.map((entry) => entry.code) } },
    }),
    tx.systemSetting.count({
      where: { key: { in: ALL_SETTINGS.map((entry) => entry.key) } },
    }),
    tx.legalRule.findMany({
      where: { deletedAt: null },
      select: { key: true, jurisdiction, versions },
    }),
    tx.requestTemplate.findMany({
      where: { deletedAt: null },
      select: { key: true, jurisdiction, channel: true, requestType: true, versions },
    }),
    tx.broker.findMany({
      where: { isDemoData: true, productionSendingEnabled: false, deletedAt: null },
      select: {
        slug: true,
        aliases: { select: { alias: true } },
        contactMethods: {
          where: { deletedAt: null },
          select: { type: true, value: true },
        },
        jurisdictionCoverage: { select: { jurisdiction } },
        seedSources: { select: { sourceTitle: true } },
      },
    }),
  ]);

  return (
    locations === JURISDICTIONS.length &&
    settings === ALL_SETTINGS.length &&
    LEGAL_RULES.every((seed) =>
      rules.some(
        (rule) =>
          rule.key === seed.key &&
          rule.jurisdiction.code === seed.jurisdictionCode &&
          hasVersions(rule.versions, seed.versions)
      )
    ) &&
    REQUEST_TEMPLATES.every((seed) =>
      templates.some(
        (template) =>
          template.key === seed.key &&
          template.jurisdiction?.code === (seed.jurisdictionCode ?? undefined) &&
          template.channel === seed.channel &&
          template.requestType === seed.requestType &&
          hasVersions(template.versions, [seed.version])
      )
    ) &&
    DEMO_BROKERS.every((seed) => {
      const row = brokers.find((broker) => broker.slug === seed.slug);
      return (
        row &&
        seed.aliases.every(({ alias }) =>
          row.aliases.some((entry) => entry.alias === alias)
        ) &&
        seed.contactMethods.every(({ type, value }) =>
          row.contactMethods.some(
            (method) => method.type === type && method.value === value
          )
        ) &&
        seed.coverage.every(({ jurisdictionCode }) =>
          row.jurisdictionCoverage.some(
            (coverage) => coverage.jurisdiction.code === jurisdictionCode
          )
        ) &&
        seed.seedSources.every(({ sourceTitle }) =>
          row.seedSources.some((source) => source.sourceTitle === sourceTitle)
        )
      );
    })
  );
}

// All normal seed writers stay out of app startup. Each writer owns transactions,
// so serialize demo installations separately and refuse interrupted or foreign
// catalogues rather than trying to repair existing data. The app and worker only
// start after this one-shot service succeeds.
export async function installDemo(db: PrismaClient) {
  return db.$transaction(
    async (guard) => {
      await guard.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('brokermogger_synthetic_demo'))`;
      const locations = await guard.jurisdiction.count();
      const rules = await guard.legalRule.count();
      const letters = await guard.requestTemplate.count();
      const brokers = await guard.broker.count();
      const settings = await guard.systemSetting.count();
      if (
        locations ||
        rules ||
        letters ||
        brokers ||
        settings ||
        (await guard.user.count())
      ) {
        if (
          locations === JURISDICTIONS.length &&
          rules === LEGAL_RULES.length &&
          letters === REQUEST_TEMPLATES.length &&
          settings === ALL_SETTINGS.length &&
          brokers === DEMO_BROKERS.length &&
          (await hasDemoContents(guard))
        )
          return "unchanged" as const;
        throw new Error("Refusing to seed a non-empty or incomplete demo database.");
      }
      await seedJurisdictions(db);
      await seedLegalRules(db);
      await seedRequestTemplates(db);
      await seedBrokers(db);
      await seedSystemSettings(db);
      if (!(await hasDemoContents(guard)))
        throw new Error("Incomplete demo installation.");
      return "installed" as const;
    },
    { timeout: 120_000 }
  );
}
