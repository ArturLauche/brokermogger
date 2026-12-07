import type { Prisma } from "@prisma/client";
import { ConfigurationError } from "@/lib/core/errors";
import { parseDatabaseConnectionSettings } from "@/lib/db/createPrismaClient";
import { canonicalJson, sha256Hex } from "@/lib/security/crypto";

export function catalogueEndpoint(connectionString: string) {
  const settings = parseDatabaseConnectionSettings(connectionString);
  const url = new URL(settings.connectionString);
  const hosts = url.searchParams.getAll("host");
  const ports = url.searchParams.getAll("port");
  // Match node-postgres's host and port precedence. An omitted port is
  // supplemented by the backend port in the transaction metadata.
  const host = hosts[0] || decodeURIComponent(url.hostname.replace(/^\[(.*)\]$/, "$1"));
  const port = ports[0] || url.port;
  if (
    !host ||
    hosts.length > 1 ||
    ports.length > 1 ||
    (port && (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535))
  ) {
    throw new ConfigurationError(
      "Cannot identify the catalogue endpoint. Set one explicit PostgreSQL host in DATABASE_URL and use a valid port."
    );
  }
  return {
    host: host.startsWith("/") ? host : host.toLowerCase(),
    port: port ? Number(port) : null,
    databasePath: url.pathname,
    schema: settings.schema,
  };
}

/** Identify the target on the same transaction connection that will read or write it. */
export async function catalogueTargetIdentity(
  tx: Prisma.TransactionClient,
  endpoint: ReturnType<typeof catalogueEndpoint>
) {
  const [target] = await tx.$queryRaw<
    {
      database: string;
      databaseOid: string;
      schema: string;
      schemaOid: string;
      serverAddress: string | null;
      serverPort: string;
    }[]
  >`
    SELECT db.datname::text AS database, db.oid::text AS "databaseOid",
           ns.nspname::text AS schema, ns.oid::text AS "schemaOid",
           pg_catalog.host(pg_catalog.inet_server_addr()) AS "serverAddress",
           pg_catalog.current_setting('port') AS "serverPort"
    FROM pg_catalog.pg_database AS db
    CROSS JOIN pg_catalog.pg_namespace AS ns
    WHERE db.datname = pg_catalog.current_database()
      AND ns.nspname = pg_catalog.current_schema()
  `;
  if (!target || target.schema !== endpoint.schema || !target.serverPort) {
    throw new ConfigurationError(
      "Cannot confirm the catalogue database and schema. Check DATABASE_URL and the connection search path."
    );
  }
  // Keep credentials, query options and raw database and endpoint names out of the output.
  return sha256Hex(canonicalJson({ endpoint, target }));
}
