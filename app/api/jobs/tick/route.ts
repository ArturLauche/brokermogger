import type { NextRequest } from "next/server";

import { env } from "@/lib/config/env";
import { hasValidBearerToken } from "@/lib/security/timingSafe";
import { createJobHandlers } from "@/lib/jobs/handlers";
import { ensureRecurringJobs } from "@/lib/jobs/recurring";
import { processOnce } from "@/lib/jobs/queue";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };
const TICK_BUDGET_MS = 20_000;

export async function POST(request: NextRequest): Promise<Response> {
  const secret = env.CRON_SECRET;
  if (!secret) {
    return Response.json(
      { error: "CRON_SECRET is not configured." },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }
  if (!hasValidBearerToken(request.headers.get("authorization"), secret)) {
    return Response.json(
      { error: "Unauthorized." },
      { status: 401, headers: NO_STORE_HEADERS }
    );
  }

  const deadline = Date.now() + TICK_BUDGET_MS;
  await ensureRecurringJobs();
  const processed = await processOnce(
    `cron-${crypto.randomUUID().slice(0, 8)}`,
    createJobHandlers(),
    () => request.signal.aborted || Date.now() >= deadline
  );
  return Response.json({ processed }, { headers: NO_STORE_HEADERS });
}
