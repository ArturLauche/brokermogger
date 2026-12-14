-- Do not infer continuity for earlier reviews or edit any sealed finding.
ALTER TABLE "BrokerResponse" ADD COLUMN "classificationSinceRevision" INTEGER;
