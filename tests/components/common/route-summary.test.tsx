import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RouteSummary } from "@/components/common/route-summary";

const choice = {
  type: "ACCESS" as const,
  count: 4,
  reviewDue: 0,
  channelCounts: { WEB_FORM: 3, POSTAL: 1, EMAIL: 0 },
  examples: ["One", "Two", "Three"].map((name) => ({
    name,
    channel: "WEB_FORM" as const,
    reviewDue: false,
    requirement: null,
  })),
};

describe("RouteSummary", () => {
  it("covers methods outside the three examples and marks a partial count", () => {
    render(
      <RouteSummary
        availability={{ choices: [choice], truncated: true }}
        mode="recommended"
      />
    );
    const ways = screen.getByRole("list");
    expect(ways).toHaveTextContent("At least 4 reviewed routes");
    expect(ways).toHaveTextContent("Web form:");
    expect(ways).toHaveTextContent("Post:");
    expect(ways).not.toHaveTextContent("Email:");
  });

  it("keeps practice links and counts distinct from reviewed submissions", () => {
    render(
      <RouteSummary
        availability={{ choices: [choice], truncated: false }}
        mode="practice"
        linkGoals
      />
    );
    expect(screen.getByRole("link")).toHaveAttribute(
      "href",
      "/requests/new?type=ACCESS&mode=practice"
    );
    expect(screen.getByRole("list")).toHaveTextContent("4 practice routes");
    expect(screen.getByRole("list")).not.toHaveTextContent(/reviewed|submit|post:/i);
  });

  it("only rules out a reviewed route for a complete, non-practice scan", () => {
    const { rerender } = render(
      <RouteSummary availability={{ choices: [], truncated: true }} mode="recommended" />
    );
    expect(screen.queryByTestId("route-negative-state")).toBeNull();
    expect(screen.getByText(/first part of the catalogue/)).toBeVisible();
    rerender(
      <RouteSummary availability={{ choices: [], truncated: false }} mode="practice" />
    );
    expect(screen.getByText(/No fictional brokers/)).toBeVisible();
    expect(screen.queryByTestId("route-negative-state")).toBeNull();
    rerender(
      <RouteSummary availability={{ choices: [], truncated: false }} mode="recommended" />
    );
    expect(screen.getByTestId("route-negative-state")).toHaveAttribute(
      "data-kind",
      "no-approved-route"
    );
  });
});
