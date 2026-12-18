/**
 * Liveness and readiness probe.
 *
 * Always answers 200 while the process is up so that a load balancer can tell
 * "app is running" from "database is down": the payload carries the database
 * state instead. Nothing about the configuration is exposed: the environment
 * name stays server side so anonymous callers cannot fingerprint the instance.
 */
import { checkDatabaseReachable } from "@/lib/db/repositories/health";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const databaseReachable = await checkDatabaseReachable();

  return Response.json(
    {
      status: "ok",
      time: new Date().toISOString(),
      database: databaseReachable ? "ok" : "unreachable",
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    }
  );
}
