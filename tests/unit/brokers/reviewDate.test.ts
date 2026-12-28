import { expect, it, vi } from "vitest";
import { reviewDate } from "@/lib/admin/brokerCommands";

it("checks the UTC date at each parse across midnight", () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date("2031-02-28T23:59:59.999Z"));
    expect(reviewDate.safeParse("2031-03-01").success).toBe(false);
    vi.advanceTimersByTime(1);
    expect(reviewDate.parse("2031-03-01")).toBe("2031-03-01");
    expect(reviewDate.safeParse("2031-03-02").success).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});
