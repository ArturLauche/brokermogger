// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import {
  BrokerBatchTable,
  type BrokerDirectoryRow,
} from "@/app/(app)/brokers/broker-batch-table";
import { MAX_BROKERS_PER_WORKFLOW } from "@/lib/requests/fairUse";

function makeBroker(index: number, prefix = "page1"): BrokerDirectoryRow {
  return {
    id: `${prefix}-broker-${index}`,
    legalName: `${prefix} Broker ${index}`,
    tradingNames: [],
    websiteUrl: `https://${prefix}-${index}.example.org`,
    category: "DATA_ENRICHMENT",
    verificationStatus: "REQUEST_METHOD_VERIFIED",
    isDemoData: false,
    productionSendingEnabled: false,
    methodLabel: "Web form (manual)",
    sourceReviewDue: false,
    selectable: true,
  };
}

describe("BrokerBatchTable", () => {
  it("reconciles hidden selections when filters or pagination change so stale IDs never consume batch capacity", () => {
    const page1 = Array.from({ length: MAX_BROKERS_PER_WORKFLOW }, (_, i) =>
      makeBroker(i + 1, "page1")
    );
    const page2 = Array.from({ length: 3 }, (_, i) => makeBroker(i + 1, "page2"));

    const { rerender } = render(
      <BrokerBatchTable
        items={page1}
        reviewing={false}
        requestType="ACCESS"
        workflowPath="/requests/new?type=ACCESS"
      />
    );

    // Fill the batch limit on page 1
    fireEvent.click(screen.getByLabelText("Select all brokers on this page"));
    expect(
      screen.getByText(
        `${MAX_BROKERS_PER_WORKFLOW} brokers selected (max ${MAX_BROKERS_PER_WORKFLOW} per batch).`
      )
    ).toBeTruthy();

    // Filter or paginate to a disjoint set of rows without unmounting
    rerender(
      <BrokerBatchTable
        items={page2}
        reviewing={false}
        requestType="ACCESS"
        workflowPath="/requests/new?type=ACCESS"
      />
    );

    expect(
      screen.getByText(
        `Select up to ${MAX_BROKERS_PER_WORKFLOW} brokers to prepare requests together.`
      )
    ).toBeTruthy();

    // Selecting a broker on page 2 must succeed (not blocked by hidden page 1 IDs)
    const firstPage2Checkbox = screen.getByLabelText(
      "Select page2 Broker 1"
    ) as HTMLInputElement;
    expect(firstPage2Checkbox.disabled).toBe(false);
    fireEvent.click(firstPage2Checkbox);
    expect(firstPage2Checkbox.checked).toBe(true);
    expect(
      screen.getByText(`1 broker selected (max ${MAX_BROKERS_PER_WORKFLOW} per batch).`)
    ).toBeTruthy();

    // Selecting a second broker on page 2 also succeeds
    const secondPage2Checkbox = screen.getByLabelText(
      "Select page2 Broker 2"
    ) as HTMLInputElement;
    fireEvent.click(secondPage2Checkbox);
    expect(secondPage2Checkbox.checked).toBe(true);
    expect(
      screen.getByText(`2 brokers selected (max ${MAX_BROKERS_PER_WORKFLOW} per batch).`)
    ).toBeTruthy();
  }, 15_000);
});
