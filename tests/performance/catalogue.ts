/** Compare two checkouts against the same disposable Postgres catalogue. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import type { Prisma, PrismaClient } from "@prisma/client";
import { env } from "@/lib/config/env";
import { createPrismaClient } from "@/lib/db/createPrismaClient";

const url = new URL(env.DATABASE_URL);
assert.equal(url.searchParams.get("schema"), "bm_benchmark_catalogue");
assert(url.pathname.endsWith("_test"));
assert(env.isTest && !env.isProduction && !env.ALLOW_EXTERNAL_SENDING);
assert.equal(env.EMAIL_PROVIDER, "mock");
assert.equal(env.STORAGE_BACKEND, "memory");

const db = createPrismaClient({
  connectionString: env.DATABASE_URL,
  log: [{ emit: "event", level: "query" }],
});
let queries = 0;
db.$on("query", () => {
  queries++;
});
// Supply the instrumented client before importing repositories or seed modules.
(globalThis as unknown as { brokermoggerPrisma: PrismaClient }).brokermoggerPrisma = db;

const profile = { countryCode: "DE", region: null, residencyConfirmed: true };
const size = 320;
const densities = { dense: 1, mixed: 2, third: 3, quarter: 4, sparse: 16 };

async function fixture() {
  const { seedJurisdictions } = await import("@/prisma/seeds/jurisdictions");
  const { seedLegalRules } = await import("@/prisma/seeds/legalRules");
  const { seedRequestTemplates } = await import("@/prisma/seeds/templates");
  const { importGermanyPostalRightsCatalogue } =
    await import("@/prisma/catalogue/germany");
  if (!(await db.broker.count())) {
    await seedJurisdictions(db, ["DE"]);
    await seedLegalRules(db, ["DE"]);
    await seedRequestTemplates(db, ["DE"]);
    const plan = await importGermanyPostalRightsCatalogue(db, env.DATABASE_URL);
    if (plan.status === "eligible")
      await importGermanyPostalRightsCatalogue(db, env.DATABASE_URL, plan);
  }
  const de = await db.jurisdiction.findUniqueOrThrow({ where: { code: "DE" } });
  const stamp = new Date("2026-12-01T10:00:00Z");
  const sourceUrl = "https://example.org/catalogue";
  for (const [mode, step] of Object.entries(densities)) {
    const existing = await db.broker.count({ where: { slug: { startsWith: mode } } });
    if (existing) {
      assert.equal(existing, size);
      continue;
    }
    const brokers: Prisma.BrokerCreateManyInput[] = [];
    const contacts: Prisma.BrokerContactMethodCreateManyInput[] = [];
    const coverage: Prisma.BrokerJurisdictionCoverageCreateManyInput[] = [];
    for (let i = 0; i < size; i++) {
      const id = mode + String(i).padStart(4, "0");
      // The email switch is off in this fixture. Only the postal contacts qualify.
      const postal = i % step === 0;
      brokers.push({
        id,
        slug: id,
        legalName: "Synthetic " + id,
        sourceUrl,
        category: "PEOPLE_SEARCH",
        isActive: true,
        isDemoData: false,
        verificationStatus: "REQUEST_METHOD_VERIFIED",
        lastVerifiedAt: stamp,
        createdAt: new Date(stamp.getTime() + i * 1000),
      });
      contacts.push({
        id: "c" + id,
        brokerId: id,
        type: postal ? "POSTAL" : "EMAIL",
        value: postal ? "Test address " + i : "mail" + i + "@example.org",
        isVerified: true,
        verifiedAt: stamp,
        verificationNote: "Synthetic verified evidence",
        sourceUrl,
      });
      coverage.push({
        id: "j" + id,
        brokerId: id,
        jurisdictionId: de.id,
        coverageType: "STATUTORY",
        supportedRequestTypes: ["ACCESS"],
      });
    }
    await db.$transaction([
      db.broker.createMany({ data: brokers }),
      db.brokerContactMethod.createMany({ data: contacts }),
      db.brokerJurisdictionCoverage.createMany({ data: coverage }),
    ]);
  }
}

type Sample = { digest: string; bytes: number; count: number; samples: number[] };

async function run() {
  const {
    getInitialBrokerContext,
    selectBrokerChoiceContext,
    listBrokersForChoice,
    findPublishedTemplate,
  } = await import("@/lib/db/repositories/catalog");
  await fixture();
  const context = await selectBrokerChoiceContext(
    await getInitialBrokerContext(profile),
    "ACCESS"
  );
  assert(context?.requestType === "ACCESS");
  const { jurisdictionId } = context;
  const initial = await getInitialBrokerContext(profile);
  assert.deepEqual(
    initial.postalRightsAvailable.map((right) => right.requestType),
    ["ACCESS", "DELETION"]
  );
  type Page = Awaited<ReturnType<typeof listBrokersForChoice>>;
  type Row = Page["items"][number];
  const operations: Record<string, () => Promise<unknown>> = {};
  const streams = new Map<string, { pages: number[]; fullDigest: string }>();
  for (const [search, step] of Object.entries(densities)) {
    const list = (cursor?: string): Promise<Page> =>
      listBrokersForChoice({ search, cursor }, context, "recommended");
    const allPages = async (sizes?: number[]): Promise<Row[]> => {
      const rows: Row[] = [];
      const cursors = new Set<string>();
      let cursor: string | null = null;
      do {
        const page = await list(cursor ?? undefined);
        sizes?.push(page.items.length);
        rows.push(...page.items);
        assert(rows.length <= size);
        cursor = page.nextCursor;
        if (cursor) {
          assert(!cursors.has(cursor));
          cursors.add(cursor);
        }
      } while (cursor);
      return rows;
    };
    const pages: number[] = [];
    const rows = await allPages(pages);
    const ids = rows.map((row) => row.id);
    streams.set(search, {
      pages,
      fullDigest: createHash("sha256").update(JSON.stringify(rows)).digest("hex"),
    });
    assert.deepEqual(
      ids,
      Array.from(
        { length: Math.ceil(size / step) },
        (_, i) => search + String(i * step).padStart(4, "0")
      ).reverse()
    );
    operations[search] = list;
    // At 1 in 16, eligible rows span the scan cap. Compare all results as well as page one.
    if (search === "sparse") operations.sparseAll = allPages;
  }
  operations.context = () => getInitialBrokerContext(profile);
  operations.current = () => getInitialBrokerContext(profile, "current");
  operations.local = () =>
    findPublishedTemplate({ jurisdictionId, requestType: "ACCESS", channel: "EMAIL" });
  operations.postal = () =>
    findPublishedTemplate({ jurisdictionId, requestType: "ACCESS", channel: "POSTAL" });
  operations.form = () =>
    findPublishedTemplate({ jurisdictionId, requestType: "ACCESS", channel: "WEB_FORM" });
  operations.fallback = () =>
    findPublishedTemplate({
      jurisdictionId,
      requestType: "SUPPRESSION",
      channel: "POSTAL",
    });

  for (let i = 0; i < 8; i++) for (const op of Object.values(operations)) await op();
  const results: Record<string, Sample> = {};
  for (let round = 0; round < 40; round++) {
    for (const [key, op] of Object.entries(operations)) {
      const startCount = queries;
      const start = performance.now();
      const value = await op();
      const elapsed = performance.now() - start;
      const count = queries - startCount;
      const payload = JSON.stringify(value);
      const digest = createHash("sha256").update(payload).digest("hex");
      const sample = (results[key] ??= {
        digest,
        bytes: Buffer.byteLength(payload),
        count,
        samples: [],
      });
      assert.equal(digest, sample.digest, key);
      assert.equal(count, sample.count, key);
      sample.samples.push(elapsed);
    }
  }
  for (const [key, sample] of Object.entries(results)) {
    const s = sample.samples.slice().sort((a, b) => a - b);
    Object.assign(sample, {
      ...streams.get(key),
      median: (s[19]! + s[20]!) / 2,
      iqr: [s[9], s[29]],
      p95: s[37],
    });
  }
  process.stdout.write(JSON.stringify(results) + "\n");
}

run().finally(() => db.$disconnect());
