import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Static guards for the trigger and function DDL inside prisma/migrations.
 * Database triggers are invisible to the Prisma schema contract, so these
 * tests pin the migration SQL text itself. They only read files: no database
 * is contacted and no migration is executed.
 */

const root = resolve(import.meta.dirname, "../../..");
const migrationsRoot = join(root, "prisma", "migrations");

const APPEND_ONLY_CONSTRAINTS = "20260815165500_append_only_and_constraints";
const SNAPSHOT_REENCODING = "20260921151000_snapshot_reencoding";
const IMMUTABLE_CATALOGUE = "20260928010000_immutable_catalogue";
const TRUNCATE_GUARDS = "20261201120000_append_only_truncate_guards";
const ACCESS_FINDINGS = "20261212090000_access_findings";

function readMigration(dir: string): string {
  return readFileSync(join(migrationsRoot, dir, "migration.sql"), "utf8");
}

/** Collapse whitespace runs so structural assertions ignore formatting. */
function flatten(sql: string): string {
  return sql.replace(/\s+/g, " ");
}

function countOccurrences(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

describe("prisma/migrations static invariants", () => {
  it("keeps the NEW.status = OLD.status disjunct in the catalogue UPDATE allowance", () => {
    const sql = flatten(readMigration(IMMUTABLE_CATALOGUE));

    // A non-DRAFT version row may only change status/updatedAt...
    expect(sql).toContain(
      "(to_jsonb(OLD) - ARRAY['status', 'updatedAt']) = (to_jsonb(NEW) - ARRAY['status', 'updatedAt'])"
    );
    // ...and only via same-status touches or the allowed lifecycle transitions.
    expect(sql).toContain(
      "AND (NEW.status = OLD.status OR (OLD.status = 'PUBLISHED' AND NEW.status IN ('SUPERSEDED', 'ARCHIVED')) OR (OLD.status = 'SUPERSEDED' AND NEW.status = 'ARCHIVED')) THEN RETURN NEW;"
    );
    // DRAFT rows stay mutable; everything else raises 0A000.
    expect(sql).toContain(
      "IF OLD.status = 'DRAFT' THEN IF TG_OP = 'DELETE' THEN RETURN OLD; END IF; RETURN NEW; END IF;"
    );
    expect(sql).toContain(
      "RAISE EXCEPTION 'Published catalogue versions are immutable; create a new version' USING ERRCODE = '0A000';"
    );
  });

  it("gates append-only DELETE and TRUNCATE on the missing-ok escape-hatch GUC", () => {
    const effective = flatten(readMigration(TRUNCATE_GUARDS));
    const gate =
      "coalesce(current_setting('brokermogger.allow_append_only_delete', true), 'off') <> 'on'";

    // The effective definition reads the GUC missing-ok in exactly the DELETE
    // and TRUNCATE branches; TRUNCATE returns NULL when the hatch is open.
    expect(countOccurrences(effective, gate)).toBe(2);
    expect(effective).toContain(
      `IF TG_OP = 'DELETE' THEN IF ${gate} THEN RAISE EXCEPTION 'Table % is append-only: DELETE requires the retention escape hatch', TG_TABLE_NAME USING ERRCODE = '0A000'; END IF; RETURN OLD; END IF;`
    );
    expect(effective).toContain(
      `IF TG_OP = 'TRUNCATE' THEN IF ${gate} THEN RAISE EXCEPTION 'Table % is append-only: TRUNCATE requires the retention escape hatch', TG_TABLE_NAME USING ERRCODE = '0A000'; END IF; RETURN NULL; END IF;`
    );
    // UPDATE is always rejected outside the GUC-gated reencode exception.
    expect(effective).toContain(
      "RAISE EXCEPTION 'Table % is append-only: UPDATE is not allowed', TG_TABLE_NAME USING ERRCODE = '0A000';"
    );
    expect(effective).toContain(
      "TG_TABLE_NAME = 'RequestSnapshot' AND coalesce(current_setting('brokermogger.reencode_snapshot', true), 'off') = 'on'"
    );
    expect(effective).toContain(
      `OLD."contentHash" = encode(sha256(convert_to(OLD.subject || E'\\n' || OLD.body, 'UTF8')), 'hex')`
    );

    // The earlier definitions predate the TRUNCATE branch: there the GUC
    // gates DELETE only.
    for (const dir of [APPEND_ONLY_CONSTRAINTS, SNAPSHOT_REENCODING]) {
      const earlier = flatten(readMigration(dir));
      expect(earlier, dir).not.toContain("TG_OP = 'TRUNCATE'");
      expect(countOccurrences(earlier, gate), dir).toBe(1);
    }
  });

  it("pairs every truncate-guard CREATE TRIGGER with a preceding DROP TRIGGER IF EXISTS", () => {
    const sql = flatten(readMigration(TRUNCATE_GUARDS));

    const pairs = [
      ...sql.matchAll(
        /DROP TRIGGER IF EXISTS (\w+) ON ("[^"]+"); CREATE TRIGGER \1 BEFORE TRUNCATE ON \2 FOR EACH STATEMENT EXECUTE FUNCTION brokermogger_append_only\(\);/g
      ),
    ];
    const mappings = pairs
      .map((match) => `${match[1] ?? ""} ON ${match[2] ?? ""}`)
      .sort();
    expect(mappings).toEqual([
      `trg_audit_log_no_truncate ON "AuditLog"`,
      `trg_consent_record_no_truncate ON "ConsentRecord"`,
      `trg_request_event_no_truncate ON "RemovalRequestEvent"`,
      `trg_request_snapshot_no_truncate ON "RequestSnapshot"`,
    ]);
    // Nothing in this migration creates or drops a trigger outside the pairs.
    expect(countOccurrences(sql, "CREATE TRIGGER ")).toBe(pairs.length);
    expect(countOccurrences(sql, "DROP TRIGGER IF EXISTS ")).toBe(pairs.length);
  });

  it("never drops a trigger function and resolves every EXECUTE FUNCTION reference", () => {
    const migrations = readdirSync(migrationsRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()
      .map((dir) => ({ dir, sql: readMigration(dir) }));

    for (const { dir, sql } of migrations) {
      expect(sql, dir).not.toMatch(/DROP\s+FUNCTION/i);
    }

    const defined = new Set(
      migrations.flatMap(({ sql }) =>
        [...sql.matchAll(/CREATE (?:OR REPLACE )?FUNCTION (\w+)/g)].map(
          (match) => match[1] ?? ""
        )
      )
    );
    const referenced = new Set(
      migrations.flatMap(({ sql }) =>
        [...sql.matchAll(/EXECUTE FUNCTION (\w+)/g)].map((match) => match[1] ?? "")
      )
    );

    expect([...referenced].filter((name) => !defined.has(name))).toEqual([]);
    expect([...defined].sort()).toEqual([
      "brokermogger_append_only",
      "brokermogger_erase_access_findings",
      "brokermogger_immutable_catalogue",
      "brokermogger_immutable_catalogue_scope",
    ]);
  });

  it("keeps erase propagation schema-aware and limited to erasure transitions", () => {
    const sql = flatten(readMigration(ACCESS_FINDINGS));

    // The erase function qualifies its dynamic DELETE with the trigger's own
    // schema (TG_TABLE_SCHEMA via format %I), never a hardcoded schema.
    expect(sql).toContain(
      `IF TG_TABLE_NAME = 'BrokerResponse' THEN EXECUTE format('DELETE FROM %I."AccessFinding" WHERE "responseId" = $1', TG_TABLE_SCHEMA) USING OLD.id; ELSE EXECUTE format('DELETE FROM %I."AccessFinding" WHERE "sourceFileId" = $1', TG_TABLE_SCHEMA) USING OLD.id; END IF; RETURN NEW;`
    );
    expect(sql).toContain(
      `CREATE TRIGGER trg_response_erase_findings AFTER UPDATE OF "deletedAt" ON "BrokerResponse" FOR EACH ROW WHEN (OLD."deletedAt" IS NULL AND NEW."deletedAt" IS NOT NULL) EXECUTE FUNCTION brokermogger_erase_access_findings();`
    );
    expect(sql).toContain(
      `CREATE TRIGGER trg_file_erase_findings AFTER UPDATE OF "deletedAt", "storageState" ON "EvidenceFile" FOR EACH ROW WHEN (NEW."deletedAt" IS NOT NULL OR NEW."storageState" <> 'READY') EXECUTE FUNCTION brokermogger_erase_access_findings();`
    );
    // AccessFinding itself guards UPDATE only, so the cascade DELETE above
    // stays possible during erasure.
    expect(sql).toContain(
      `CREATE TRIGGER trg_access_finding_no_update BEFORE UPDATE ON "AccessFinding" FOR EACH ROW EXECUTE FUNCTION brokermogger_append_only();`
    );
  });
});
