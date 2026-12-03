ALTER TABLE "OutboundEmail" ADD COLUMN "reconciliationReferenceEnc" TEXT;

-- Earlier versions accepted a user-supplied ID into the delivery ledger.
-- Keep it as historical reconciliation data, but detach unprocessed callbacks
-- that were attributed solely through a manually reconciled ID.
WITH detached AS (
  UPDATE "EmailWebhookEvent" e
  SET "ownerUserId" = NULL
  WHERE e."processedAt" IS NULL
    AND e."outboundEmailId" IS NULL
    AND e."eventType" <> 'email.received'
    AND EXISTS (
      SELECT 1 FROM "OutboundEmail" o
      WHERE o."providerMessageId" = e."providerMessageId"
        AND o."userId" = e."ownerUserId"
        AND o."reconciledAt" IS NOT NULL
    )
    AND NOT EXISTS (
      SELECT 1 FROM "OutboundEmail" o
      WHERE o."providerMessageId" = e."providerMessageId"
        AND o."userId" = e."ownerUserId"
        AND o.provider IN ('RESEND', 'SANDBOX')
        AND o."dispatchState" <> 'CANCELLED'
        AND o."reconciledAt" IS NULL
    )
  RETURNING e.id
)
UPDATE "BackgroundJob" job
SET "relatedUserId" = NULL
FROM detached
WHERE job."idempotencyKey" = 'webhook:' || detached.id;
