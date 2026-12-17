import type { PrismaClient } from "@prisma/client";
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
          brokers ===
            (await guard.broker.count({
              where: {
                slug: { in: DEMO_BROKERS.map((row) => row.slug) },
                isDemoData: true,
                productionSendingEnabled: false,
                deletedAt: null,
              },
            }))
        )
          return "unchanged" as const;
        throw new Error("Refusing to seed a non-empty or incomplete demo database.");
      }
      await seedJurisdictions(db);
      await seedLegalRules(db);
      await seedRequestTemplates(db);
      await seedBrokers(db);
      await seedSystemSettings(db);
      return "installed" as const;
    },
    { timeout: 120_000 }
  );
}
