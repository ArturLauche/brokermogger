-- Additive. Existing replies and classifications confer no finding.
CREATE TABLE "AccessFinding" (
  "id" TEXT NOT NULL,
  "responseId" TEXT NOT NULL,
  "sourceFileId" TEXT,
  "revision" INTEGER NOT NULL CHECK ("revision" > 0),
  "reviewRevision" INTEGER NOT NULL CHECK ("reviewRevision" > 0),
  "outcomeEnc" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AccessFinding_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AccessFinding_id_fkey" FOREIGN KEY ("id") REFERENCES "RemovalRequestEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "AccessFinding_responseId_fkey" FOREIGN KEY ("responseId") REFERENCES "BrokerResponse"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "AccessFinding_sourceFileId_fkey" FOREIGN KEY ("sourceFileId") REFERENCES "EvidenceFile"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "AccessFinding_responseId_revision_key" ON "AccessFinding"("responseId", "revision");
CREATE INDEX "AccessFinding_sourceFileId_idx" ON "AccessFinding"("sourceFileId");

-- Corrections preserve the original. Deletion must remain possible when a source
-- is erased, including during a rolling upgrade with an older app or worker.
CREATE TRIGGER trg_access_finding_no_update
  BEFORE UPDATE ON "AccessFinding"
  FOR EACH ROW EXECUTE FUNCTION brokermogger_append_only();

CREATE FUNCTION brokermogger_erase_access_findings() RETURNS trigger AS $$
BEGIN
  IF TG_TABLE_NAME = 'BrokerResponse' THEN
    EXECUTE format('DELETE FROM %I."AccessFinding" WHERE "responseId" = $1', TG_TABLE_SCHEMA) USING OLD.id;
  ELSE
    EXECUTE format('DELETE FROM %I."AccessFinding" WHERE "sourceFileId" = $1', TG_TABLE_SCHEMA) USING OLD.id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_response_erase_findings
  AFTER UPDATE OF "deletedAt" ON "BrokerResponse"
  FOR EACH ROW WHEN (OLD."deletedAt" IS NULL AND NEW."deletedAt" IS NOT NULL)
  EXECUTE FUNCTION brokermogger_erase_access_findings();

CREATE TRIGGER trg_file_erase_findings
  AFTER UPDATE OF "deletedAt", "storageState" ON "EvidenceFile"
  FOR EACH ROW WHEN (NEW."deletedAt" IS NOT NULL OR NEW."storageState" <> 'READY')
  EXECUTE FUNCTION brokermogger_erase_access_findings();
