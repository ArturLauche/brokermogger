/**
 * Background worker entry point.
 *
 * Polls `BackgroundJob` and runs registered handlers. Development and
 * production both use this process (`npm run worker`). There is no Redis.
 *
 * Handlers for sending, follow-ups, notifications, reports, deletion and
 * retention are registered here so a single worker binary covers the MVP.
 */
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { writeFile, unlink } from "node:fs/promises";
import { prisma } from "@/lib/db/client";
import {
  registerWorker,
  refreshWorkerHeartbeat,
  stopWorkerHeartbeat,
  WORKER_HEARTBEAT_INTERVAL_MS,
} from "@/lib/db/repositories/workers";

import { env } from "@/lib/config/env";
import { createJobHandlers } from "@/lib/jobs/handlers";
import { processOnce } from "@/lib/jobs/queue";
import { ensureRecurringJobs } from "@/lib/jobs/recurring";
import type { JobHandlerRegistry } from "@/lib/jobs/types";
import { createLogger } from "@/lib/observability/logger";

const log = createLogger("worker");

async function main(): Promise<void> {
  const workerId = `worker-${randomUUID()}`;
  const handlers: JobHandlerRegistry = createJobHandlers();

  await ensureRecurringJobs();
  let lastEnsureAt = Date.now();
  const ensureEveryMs = 10 * 60 * 1000;

  log.info(
    {
      workerId,
      pollIntervalMs: env.JOB_POLL_INTERVAL_MS,
      batchSize: env.JOB_BATCH_SIZE,
    },
    "Worker started"
  );

  let stopping = false;
  let heartbeatTimer: ReturnType<typeof setTimeout> | undefined;
  let heartbeatTask: Promise<void> | undefined;
  let wakeSleep: (() => void) | undefined;
  const stop = () => {
    stopping = true;
    clearTimeout(heartbeatTimer);
    wakeSleep?.();
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);

  await registerWorker(workerId);
  const heartbeat = async () => {
    try {
      if (!(await refreshWorkerHeartbeat(workerId))) {
        log.error({ workerId }, "Worker lost its heartbeat record; stopping");
        process.exitCode = 1;
        stop();
      }
    } catch (error) {
      log.error({ err: error }, "Worker process heartbeat failed");
    }
    if (!stopping) scheduleHeartbeat();
  };
  const scheduleHeartbeat = () => {
    heartbeatTimer = setTimeout(() => {
      heartbeatTask = heartbeat();
    }, WORKER_HEARTBEAT_INTERVAL_MS);
    heartbeatTimer.unref();
  };
  try {
    if (env.WORKER_HEALTH_FILE)
      await writeFile(env.WORKER_HEALTH_FILE, workerId, { mode: 0o600 });
    scheduleHeartbeat();
    while (!stopping) {
      try {
        if (Date.now() - lastEnsureAt >= ensureEveryMs) {
          await ensureRecurringJobs();
          lastEnsureAt = Date.now();
        }
        const processed = await processOnce(workerId, handlers, () => stopping);
        if (processed === 0 && !stopping) {
          await interruptibleSleep(env.JOB_POLL_INTERVAL_MS, (wake) => {
            wakeSleep = wake;
          });
        }
      } catch (error) {
        log.error({ err: error }, "Worker loop failed");
        if (!stopping) {
          await interruptibleSleep(env.JOB_POLL_INTERVAL_MS, (wake) => {
            wakeSleep = wake;
          });
        }
      }
    }
  } finally {
    stop();
    try {
      await heartbeatTask;
      await stopWorkerHeartbeat(workerId);
    } catch (error) {
      log.error({ err: error }, "Failed to stop worker heartbeat cleanly");
    } finally {
      if (env.WORKER_HEALTH_FILE)
        await unlink(env.WORKER_HEALTH_FILE).catch(() => undefined);
    }
  }

  log.info({ workerId }, "Worker stopped");
}

function interruptibleSleep(
  ms: number,
  registerWake: (wake: () => void) => void
): Promise<void> {
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      registerWake(() => undefined);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    registerWake(finish);
  });
}

main()
  .finally(() => prisma.$disconnect())
  .catch((error) => {
    log.error({ err: error }, "Worker exited");
    process.exitCode = 1;
  });
