import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  CHANNEL_EXPECTATION,
  RouteNegativeState,
  type RouteNegativeKind,
} from "@/components/common/route-negative-state";

const KINDS: RouteNegativeKind[] = [
  "unsupported-region",
  "no-approved-route",
  "missing-approved-translation",
  "sending-disabled",
];

describe("RouteNegativeState", () => {
  it.each(KINDS)(
    "renders the %s state with testid, kind, title and explanation",
    (kind) => {
      render(<RouteNegativeState kind={kind} />);
      const state = screen.getByTestId("route-negative-state");
      expect(state).toHaveAttribute("data-kind", kind);
      expect(state.querySelector("h2")).not.toBeNull();
      expect(state.textContent).not.toBe("");
      // Never a live region: pages keep exactly one role="status" of their own.
      expect(state).not.toHaveAttribute("role", "status");
      expect(state).not.toHaveAttribute("role", "alert");
    }
  );

  it("renders the requested heading level", () => {
    render(<RouteNegativeState kind="no-approved-route" headingLevel={3} />);
    expect(
      screen.getByRole("heading", {
        level: 3,
        name: "No reviewed route for this request",
      })
    ).toBeInTheDocument();
  });

  it("links to the broker directory by default and hides it on request", () => {
    const { rerender } = render(<RouteNegativeState kind="sending-disabled" />);
    expect(
      screen.getByRole("link", { name: "Browse the broker directory" })
    ).toHaveAttribute("href", "/brokers");
    rerender(<RouteNegativeState kind="sending-disabled" showDirectoryLink={false} />);
    expect(
      screen.queryByRole("link", { name: "Browse the broker directory" })
    ).not.toBeInTheDocument();
  });

  it("renders the practice alternative only for a given goal", () => {
    const { rerender } = render(<RouteNegativeState kind="no-approved-route" />);
    expect(
      screen.queryByRole("link", { name: /practice mode/i })
    ).not.toBeInTheDocument();
    rerender(<RouteNegativeState kind="no-approved-route" practiceGoal="OPT_OUT" />);
    expect(
      screen.getByRole("link", { name: "Open practice mode with fictional brokers" })
    ).toHaveAttribute("href", "/onboarding?type=OPT_OUT&mode=practice");
  });

  it("appends the optional detail to the explanation", () => {
    render(
      <RouteNegativeState
        kind="no-approved-route"
        detail="The maintainer needs to add a letter first."
      />
    );
    expect(
      screen.getByText(/The maintainer needs to add a letter first\./)
    ).toBeInTheDocument();
  });

  it("never presents a self-submitted letter as sent", () => {
    render(<RouteNegativeState kind="sending-disabled" />);
    const state = screen.getByTestId("route-negative-state");
    expect(state).toHaveTextContent("submit it yourself");
    expect(state).not.toHaveTextContent(/mark(ed)? as sent/i);
  });
});

describe("CHANNEL_EXPECTATION", () => {
  it("distinguishes approved email from self-submitted post", () => {
    expect(CHANNEL_EXPECTATION.EMAIL).toMatch(/review and approve/);
    expect(CHANNEL_EXPECTATION.POSTAL).toMatch(/print, frank and post/);
    expect(CHANNEL_EXPECTATION.WEB_FORM).toMatch(/yourself/);
  });
});
