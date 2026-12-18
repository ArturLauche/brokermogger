import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ReadinessMatrix, type ReadinessRow } from "@/components/admin/readiness-matrix";

function row(
  partial: Partial<ReadinessRow> &
    Pick<ReadinessRow, "jurisdictionCode" | "requestType" | "status">
): ReadinessRow {
  return {
    jurisdictionName: "Germany",
    channel: null,
    brokerName: null,
    reason: "Synthetic reason.",
    fixHref: null,
    ...partial,
  };
}

describe("ReadinessMatrix", () => {
  it("groups rows by jurisdiction with one testid row each", () => {
    render(
      <ReadinessMatrix
        rows={[
          row({ jurisdictionCode: "DE", requestType: "DELETION", status: "ready" }),
          row({
            jurisdictionCode: "DE",
            requestType: "ACCESS",
            status: "missing-template",
          }),
          row({
            jurisdictionCode: "US-CA",
            jurisdictionName: "California",
            requestType: "OPT_OUT",
            status: "sending-disabled",
          }),
        ]}
      />
    );
    const rows = screen.getAllByTestId("readiness-row");
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveAttribute("data-status", "ready");
    expect(rows[1]).toHaveAttribute("data-status", "missing-template");
    expect(rows[2]).toHaveAttribute("data-status", "sending-disabled");
    expect(
      screen.getByRole("heading", { level: 3, name: /Germany/ })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 3, name: /California/ })
    ).toBeInTheDocument();
  });

  it("always carries the status as text, never colour alone", () => {
    render(
      <ReadinessMatrix
        rows={[
          row({
            jurisdictionCode: "DE",
            requestType: "DELETION",
            status: "missing-broker-route",
          }),
          row({
            jurisdictionCode: "DE",
            requestType: "ACCESS",
            status: "missing-approved-translation",
          }),
          row({
            jurisdictionCode: "DE",
            requestType: "OBJECTION",
            status: "jurisdiction-inactive",
          }),
        ]}
      />
    );
    expect(screen.getByText("No broker route")).toBeInTheDocument();
    expect(screen.getByText("Translation not approved")).toBeInTheDocument();
    expect(screen.getByText("Jurisdiction inactive")).toBeInTheDocument();
  });

  it("labels the deletion type like the composer and shows channel and broker", () => {
    render(
      <ReadinessMatrix
        rows={[
          row({
            jurisdictionCode: "DE",
            requestType: "DELETION",
            status: "ready",
            channel: "POSTAL",
            brokerName: "Synthetic Broker",
          }),
        ]}
      />
    );
    const item = screen.getByTestId("readiness-row");
    expect(within(item).getByText("Deletion / erasure")).toBeInTheDocument();
    expect(within(item).getByText("POSTAL")).toBeInTheDocument();
    expect(within(item).getByText("Synthetic Broker")).toBeInTheDocument();
    expect(within(item).getByText("Ready")).toBeInTheDocument();
  });

  it("links the fix target with an accessible name that names the row", () => {
    render(
      <ReadinessMatrix
        rows={[
          row({
            jurisdictionCode: "DE",
            requestType: "ACCESS",
            status: "missing-template",
            fixHref: "/admin/templates",
          }),
        ]}
      />
    );
    const link = screen.getByRole("link", {
      name: "Fix in admin for access in Germany",
    });
    expect(link).toHaveAttribute("href", "/admin/templates");
  });

  it("renders no fix link when fixHref is null", () => {
    render(
      <ReadinessMatrix
        rows={[row({ jurisdictionCode: "DE", requestType: "ACCESS", status: "ready" })]}
      />
    );
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});
