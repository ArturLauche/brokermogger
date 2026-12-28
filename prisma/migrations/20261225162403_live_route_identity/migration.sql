-- A withdrawn route remains part of request history. Only one current
-- identity may exist, including while its replacement awaits review.
BEGIN;
CREATE UNIQUE INDEX "BrokerRequestRoute_live_identity"
    ON "BrokerRequestRoute" ("brokerId", "jurisdictionId", "requestType", "channel")
    WHERE "deletedAt" IS NULL AND "status" <> 'RETIRED';
-- PostgreSQL truncated the previous generated name to 63 bytes.
DROP INDEX "BrokerRequestRoute_brokerId_jurisdictionId_requestType_channel_";

-- A hard delete must never turn a sealed route binding into a legacy request.
ALTER TABLE "RemovalRequest" DROP CONSTRAINT "RemovalRequest_brokerRequestRouteId_fkey",
    ADD CONSTRAINT "RemovalRequest_brokerRequestRouteId_fkey"
    FOREIGN KEY ("brokerRequestRouteId") REFERENCES "BrokerRequestRoute"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
COMMIT;
