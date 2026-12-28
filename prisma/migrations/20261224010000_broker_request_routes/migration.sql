-- D2 contract: route-level identity (BrokerRequestRoute) + one-to-one
-- coverage-review satellite (BrokerJurisdictionCoverageReview) +
-- RemovalRequest route binding.
--
-- Additive only: no existing column is altered or dropped and no existing
-- migration is edited. The legacy BrokerJurisdictionCoverage table gains no
-- scalar, index or FK and keeps its exact prior shape; the only existing-table
-- change is the intentional nullable RemovalRequest.brokerRequestRouteId
-- column with its index and FK. The deterministic backfill (blanket demotion,
-- coverage review metadata, the evidence-justified route inserts) is NOT in
-- this DDL; per orchestrator ruling Q5 it lives in the reviewed TypeScript
-- script scripts/backfill-broker-routes.ts (dry-run default, explicit
-- --apply, run post-migrate). Ambiguous legacy relations stay explicitly
-- UNVERIFIED / fail-closed (satellite absence) instead of guessed links.
--
-- Satellite absence represents requiresLegalReview=true (fail-closed): any
-- coverage row the backfill did not explicitly review becomes non-confirmed
-- under confirmedRequestCoverage until a human review records otherwise.

-- CreateEnum
CREATE TYPE "BrokerRouteStatus" AS ENUM ('UNVERIFIED', 'REVIEWED', 'ACTIVE', 'RETIRED');

-- CreateTable
CREATE TABLE "BrokerRequestRoute" (
    "id" TEXT NOT NULL,
    "brokerId" TEXT NOT NULL,
    "jurisdictionId" TEXT NOT NULL,
    "requestType" "RequestType" NOT NULL,
    "channel" "RequestChannel" NOT NULL,
    "status" "BrokerRouteStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "contactMethodId" TEXT,
    "legalRuleVersionId" TEXT,
    "templateKey" TEXT,
    "matchingRequirements" JSONB NOT NULL DEFAULT '{}',
    "sourceUrl" TEXT,
    "sourceTitle" TEXT,
    "evidenceNote" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewedBy" TEXT,
    "activatedAt" TIMESTAMP(3),
    "activatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "updatedById" TEXT,

    CONSTRAINT "BrokerRequestRoute_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BrokerRequestRoute_brokerId_jurisdictionId_requestType_channel_key" ON "BrokerRequestRoute"("brokerId", "jurisdictionId", "requestType", "channel");

-- CreateIndex
CREATE INDEX "BrokerRequestRoute_brokerId_status_idx" ON "BrokerRequestRoute"("brokerId", "status");

-- CreateIndex
CREATE INDEX "BrokerRequestRoute_jurisdictionId_idx" ON "BrokerRequestRoute"("jurisdictionId");

-- CreateIndex
CREATE INDEX "BrokerRequestRoute_contactMethodId_idx" ON "BrokerRequestRoute"("contactMethodId");

-- AddForeignKey
ALTER TABLE "BrokerRequestRoute" ADD CONSTRAINT "BrokerRequestRoute_brokerId_fkey" FOREIGN KEY ("brokerId") REFERENCES "Broker"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BrokerRequestRoute" ADD CONSTRAINT "BrokerRequestRoute_jurisdictionId_fkey" FOREIGN KEY ("jurisdictionId") REFERENCES "Jurisdiction"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BrokerRequestRoute" ADD CONSTRAINT "BrokerRequestRoute_contactMethodId_fkey" FOREIGN KEY ("contactMethodId") REFERENCES "BrokerContactMethod"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BrokerRequestRoute" ADD CONSTRAINT "BrokerRequestRoute_legalRuleVersionId_fkey" FOREIGN KEY ("legalRuleVersionId") REFERENCES "LegalRuleVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateTable: one-to-one coverage-review satellite (D2 foundation). The
-- legacy BrokerJurisdictionCoverage table is deliberately untouched.
CREATE TABLE "BrokerJurisdictionCoverageReview" (
    "id" TEXT NOT NULL,
    "coverageId" TEXT NOT NULL,
    "legalRuleVersionId" TEXT,
    "requiresLegalReview" BOOLEAN NOT NULL DEFAULT true,
    "sourceUrl" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BrokerJurisdictionCoverageReview_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BrokerJurisdictionCoverageReview_coverageId_key" ON "BrokerJurisdictionCoverageReview"("coverageId");

-- CreateIndex
CREATE INDEX "BrokerJurisdictionCoverageReview_legalRuleVersionId_idx" ON "BrokerJurisdictionCoverageReview"("legalRuleVersionId");

-- AddForeignKey
ALTER TABLE "BrokerJurisdictionCoverageReview" ADD CONSTRAINT "BrokerJurisdictionCoverageReview_coverageId_fkey" FOREIGN KEY ("coverageId") REFERENCES "BrokerJurisdictionCoverage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BrokerJurisdictionCoverageReview" ADD CONSTRAINT "BrokerJurisdictionCoverageReview_legalRuleVersionId_fkey" FOREIGN KEY ("legalRuleVersionId") REFERENCES "LegalRuleVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AlterTable: nullable route binding on requests (D2 spec section 1.5). All
-- existing rows stay NULL and keep the legacy code path unchanged.
ALTER TABLE "RemovalRequest" ADD COLUMN "brokerRequestRouteId" TEXT;

-- CreateIndex
CREATE INDEX "RemovalRequest_brokerRequestRouteId_idx" ON "RemovalRequest"("brokerRequestRouteId");

-- AddForeignKey
ALTER TABLE "RemovalRequest" ADD CONSTRAINT "RemovalRequest_brokerRequestRouteId_fkey" FOREIGN KEY ("brokerRequestRouteId") REFERENCES "BrokerRequestRoute"("id") ON DELETE SET NULL ON UPDATE CASCADE;
