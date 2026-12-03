-- Extend brokermogger_append_only() to also reject TRUNCATE unless the
-- transaction-local retention escape hatch is explicitly enabled, and attach
-- BEFORE TRUNCATE statement triggers to all four append-only tables.
CREATE OR REPLACE FUNCTION brokermogger_append_only() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF TG_TABLE_NAME = 'RequestSnapshot'
       AND coalesce(current_setting('brokermogger.reencode_snapshot', true), 'off') = 'on' THEN
      IF OLD."payloadEnc" IS NULL AND NEW."payloadEnc" IS NOT NULL
         AND NEW.subject = '' AND NEW.body = ''
         AND OLD."contentHash" = encode(sha256(convert_to(OLD.subject || E'\n' || OLD.body, 'UTF8')), 'hex')
         AND (to_jsonb(OLD) - ARRAY['subject', 'body', 'payloadEnc', 'updatedAt'])
             = (to_jsonb(NEW) - ARRAY['subject', 'body', 'payloadEnc', 'updatedAt']) THEN
        RETURN NEW;
      END IF;
    END IF;
    RAISE EXCEPTION 'Table % is append-only: UPDATE is not allowed', TG_TABLE_NAME USING ERRCODE = '0A000';
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF coalesce(current_setting('brokermogger.allow_append_only_delete', true), 'off') <> 'on' THEN
      RAISE EXCEPTION 'Table % is append-only: DELETE requires the retention escape hatch', TG_TABLE_NAME USING ERRCODE = '0A000';
    END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'TRUNCATE' THEN
    IF coalesce(current_setting('brokermogger.allow_append_only_delete', true), 'off') <> 'on' THEN
      RAISE EXCEPTION 'Table % is append-only: TRUNCATE requires the retention escape hatch', TG_TABLE_NAME USING ERRCODE = '0A000';
    END IF;
    RETURN NULL;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_log_no_truncate ON "AuditLog";
CREATE TRIGGER trg_audit_log_no_truncate
  BEFORE TRUNCATE ON "AuditLog"
  FOR EACH STATEMENT EXECUTE FUNCTION brokermogger_append_only();

DROP TRIGGER IF EXISTS trg_request_event_no_truncate ON "RemovalRequestEvent";
CREATE TRIGGER trg_request_event_no_truncate
  BEFORE TRUNCATE ON "RemovalRequestEvent"
  FOR EACH STATEMENT EXECUTE FUNCTION brokermogger_append_only();

DROP TRIGGER IF EXISTS trg_request_snapshot_no_truncate ON "RequestSnapshot";
CREATE TRIGGER trg_request_snapshot_no_truncate
  BEFORE TRUNCATE ON "RequestSnapshot"
  FOR EACH STATEMENT EXECUTE FUNCTION brokermogger_append_only();

DROP TRIGGER IF EXISTS trg_consent_record_no_truncate ON "ConsentRecord";
CREATE TRIGGER trg_consent_record_no_truncate
  BEFORE TRUNCATE ON "ConsentRecord"
  FOR EACH STATEMENT EXECUTE FUNCTION brokermogger_append_only();
