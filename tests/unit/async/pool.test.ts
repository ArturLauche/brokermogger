import { describe, expect, it } from "vitest";

import { mapPool } from "@/lib/async/pool";

describe("mapPool", () => {
  it("preserves input order with bounded concurrency", async () => {
    const started: number[] = [];
    const result = await mapPool([3, 1, 2], 2, async (value) => {
      started.push(value);
      await new Promise((resolve) => {
        setTimeout(resolve, value * 5);
      });
      return value * 10;
    });
    expect(result).toEqual([30, 10, 20]);
    expect(started).toHaveLength(3);
  });

  it("returns an empty array for empty input", async () => {
    expect(await mapPool([], 4, async (value) => value)).toEqual([]);
  });

  it("drains active work before rejecting and does not start queued work after failure", async () => {
    const failure = new Error("storage failed");
    let failFirst!: () => void;
    let finishSecond!: () => void;
    const first = new Promise<void>((resolve) => {
      failFirst = resolve;
    });
    const second = new Promise<void>((resolve) => {
      finishSecond = resolve;
    });
    const started: number[] = [];
    let settled = false;
    const result = mapPool([1, 2, 3, 4], 2, async (item) => {
      started.push(item);
      if (item === 1) {
        await first;
        throw failure;
      }
      await second;
      return item;
    });
    const observed = result.catch((error: unknown) => {
      settled = true;
      return error;
    });
    failFirst();
    await first;
    await Promise.resolve();
    expect(settled).toBe(false);
    finishSecond();
    expect(await observed).toBe(failure);
    expect(started).toEqual([1, 2]);
  });
});
