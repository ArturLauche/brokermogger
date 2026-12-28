import { randomUUID } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { claimDueJobs } from "@/lib/db/repositories/jobs";
import { dateInTimeZone } from "@/lib/format/datetime";
import { runClaimedJob } from "@/lib/jobs/queue";
import { listReports, renderReportForJob, requestReport } from "@/lib/reports/service";
import { generateRequests } from "@/lib/requests/generation";
import { clearMemoryStorage } from "@/lib/storage";
import { workflowFixture } from "../../helpers/workflow";

// Exercise real generation and publication without rendering 25,000 PDF entries.
vi.mock("@/lib/reports/limits", () => ({ MAX_REPORT_REQUESTS: 1 }));

afterEach(clearMemoryStorage);

it.each(["JSON", "PDF"])(
  "retains the matched count when the %s report is partial",
  async (format) => {
    const { actor, input, user } = await workflowFixture({ brokerCount: 2 });
    const from = dateInTimeZone(new Date(), user.timezone);
    await generateRequests(actor, input);
    await requestReport(actor, {
      profileId: input.profileId,
      dateFrom: from,
      dateTo: dateInTimeZone(new Date(), user.timezone),
      format,
      submissionKey: randomUUID(),
    });
    const [job] = await claimDueJobs("partial-report", 1);
    expect(job?.type).toBe("GENERATE_REPORT");
    await runClaimedJob(job!, { GENERATE_REPORT: renderReportForJob });
    expect((await listReports(actor)).items[0]).toMatchObject({
      status: "READY",
      processedRequests: 1,
      totalRequests: 2,
    });
  }
);
