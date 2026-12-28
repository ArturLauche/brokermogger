import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { AvailabilityForm } from "@/app/availability/availability-form";

const { checkAvailability } = vi.hoisted(() => ({
  checkAvailability: vi.fn(),
}));
vi.mock("@/app/availability/actions", () => ({ checkAvailability }));

const AREA_LABEL = "Country, US state, or Canadian province";
const GOAL_LABEL = "I want to";
const SEARCH_LABEL = "Find your region";
const NO_MATCHES_COPY = "No locations match this filter. Clear or change the search.";
const UNAVAILABLE_HEADING = "Catalogue check unavailable";
const UNAVAILABLE_COPY =
  "We couldn’t check the catalogue. Select ‘Check availability’ to try again before entering personal details.";
const VOLUNTARY_COPY = "Voluntary requests only. No state-specific right is assumed.";
const LOCATION_DETAIL = "Choose a country, US state, or Canadian province from the list.";

function mockUnavailable() {
  checkAvailability.mockImplementation(async (_prev: unknown, data: FormData) => ({
    area: String(data.get("area")),
    type: String(data.get("type")),
    kind: "unavailable",
  }));
}

async function selectAreaAndGoal(
  user: ReturnType<typeof userEvent.setup>,
  area = "DE",
  goal = "ACCESS"
) {
  await user.selectOptions(screen.getByLabelText(AREA_LABEL), area);
  await user.selectOptions(screen.getByLabelText(GOAL_LABEL), goal);
}

describe("AvailabilityForm labels", () => {
  it("associates every label with a useId-based control id", () => {
    render(<AvailabilityForm />);
    const search = screen.getByLabelText(SEARCH_LABEL);
    const area = screen.getByLabelText(AREA_LABEL);
    const goal = screen.getByLabelText(GOAL_LABEL);
    for (const control of [search, area, goal]) {
      expect(control.id).toBeTruthy();
    }
    expect(search.id).not.toBe("area-search");
    expect(area.id).not.toBe("area");
    expect(goal.id).not.toBe("goal");
    expect(screen.getByText(SEARCH_LABEL)).toHaveAttribute("for", search.id);
    expect(screen.getByText(AREA_LABEL)).toHaveAttribute("for", area.id);
    expect(screen.getByText(GOAL_LABEL)).toHaveAttribute("for", goal.id);
  });

  it("gives two form instances distinct control ids", () => {
    render(
      <>
        <AvailabilityForm />
        <AvailabilityForm />
      </>
    );
    const searchIds = screen.getAllByLabelText(SEARCH_LABEL).map((el) => el.id);
    expect(searchIds).toHaveLength(2);
    expect(new Set(searchIds).size).toBe(2);
    const areaIds = screen.getAllByLabelText(AREA_LABEL).map((el) => el.id);
    expect(areaIds).toHaveLength(2);
    expect(new Set(areaIds).size).toBe(2);
    const goalIds = screen.getAllByLabelText(GOAL_LABEL).map((el) => el.id);
    expect(goalIds).toHaveLength(2);
    expect(new Set(goalIds).size).toBe(2);
  });
});

describe("AvailabilityForm filter feedback", () => {
  it("matches accented province names and keeps matching selections", async () => {
    const user = userEvent.setup();
    render(<AvailabilityForm />);
    await selectAreaAndGoal(user, "CA-QC");
    await user.type(screen.getByLabelText(SEARCH_LABEL), "Québec");
    expect(screen.getByText("1 location shown")).toBeInTheDocument();
    expect(screen.getByLabelText(AREA_LABEL)).toHaveValue("CA-QC");
  });

  it("clears an excluded location and its result even after clearing the filter", async () => {
    const user = userEvent.setup();
    mockUnavailable();
    render(<AvailabilityForm />);
    await selectAreaAndGoal(user);
    await user.click(screen.getByRole("button", { name: "Check availability" }));
    await screen.findByRole("heading", { name: UNAVAILABLE_HEADING });

    const search = screen.getByLabelText(SEARCH_LABEL);
    await user.type(search, "Canada");
    expect(screen.getByLabelText(AREA_LABEL)).toHaveValue("");
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    await user.clear(search);
    expect(screen.getByLabelText(AREA_LABEL)).toHaveValue("");
    expect(screen.getByLabelText(GOAL_LABEL)).toHaveValue("ACCESS");
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("shows visible non-live zero-match feedback associated with the select", async () => {
    const user = userEvent.setup();
    render(<AvailabilityForm />);
    const search = screen.getByLabelText(SEARCH_LABEL);
    await user.type(search, "zzz-no-such-place");
    const message = screen.getByText(NO_MATCHES_COPY);
    expect(message).toBeVisible();
    expect(message).not.toHaveAttribute("aria-live");
    expect(message).not.toHaveAttribute("role");
    expect(message.closest('[role="status"]')).toBeNull();
    const areaSelect = screen.getByLabelText(AREA_LABEL);
    expect(areaSelect.getAttribute("aria-describedby")?.split(" ")).toContain(message.id);
    expect(screen.getByText("0 locations shown")).toHaveAttribute("aria-live", "polite");
    await user.clear(search);
    expect(screen.queryByText(NO_MATCHES_COPY)).not.toBeInTheDocument();
  });

  it("keeps the sr-only live match count in sync with the filter", async () => {
    const user = userEvent.setup();
    render(<AvailabilityForm />);
    const count = screen.getByText(/^\d+ locations? shown$/);
    expect(count).toHaveAttribute("aria-live", "polite");
    expect(count).toHaveClass("sr-only");
    const initial = count.textContent;
    await user.type(screen.getByLabelText(SEARCH_LABEL), "canada");
    const filtered = screen.getByText("14 locations shown");
    expect(filtered).toHaveAttribute("aria-live", "polite");
    expect(filtered.textContent).not.toBe(initial);
  });
});

describe("AvailabilityForm submission states", () => {
  it("does not rule out a route when the scan stops before the end of the catalogue", async () => {
    const user = userEvent.setup();
    checkAvailability.mockResolvedValueOnce({
      area: "DE",
      type: "ACCESS",
      kind: "ready",
      jurisdiction: "Germany",
      voluntary: false,
      practice: false,
      truncated: true,
      choices: [
        { type: "ACCESS", count: 0, reviewDue: 0, channelCounts: {}, examples: [] },
      ],
    });
    render(<AvailabilityForm />);
    await selectAreaAndGoal(user);
    await user.click(screen.getByRole("button", { name: "Check availability" }));
    expect(
      await screen.findByText("No matches in the first part of the catalogue")
    ).toBeVisible();
    expect(
      screen.queryByText("No reviewed route for this request")
    ).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Continue with this goal" })).toBeVisible();
  });

  it("announces the pending state in the single status region while the check runs", async () => {
    const user = userEvent.setup();
    let resolveCheck: (value: unknown) => void = () => {};
    checkAvailability.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveCheck = resolve;
        })
    );
    render(<AvailabilityForm />);
    await selectAreaAndGoal(user);
    await user.click(screen.getByRole("button", { name: "Check availability" }));
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "Checking reviewed routes on this instance…"
      )
    );
    expect(screen.getByRole("button", { name: "Checking…" })).toBeDisabled();
    expect(screen.getAllByRole("status")).toHaveLength(1);
    await act(async () => {
      resolveCheck({
        area: "DE",
        type: "ACCESS",
        kind: "unavailable",
      });
    });
    await waitFor(() =>
      expect(
        screen.getByRole("heading", { name: UNAVAILABLE_HEADING })
      ).toBeInTheDocument()
    );
  });

  it("suppresses a stale result when the selection changes without resubmitting", async () => {
    const user = userEvent.setup();
    mockUnavailable();
    render(<AvailabilityForm />);
    await selectAreaAndGoal(user);
    await user.click(screen.getByRole("button", { name: "Check availability" }));
    await waitFor(() =>
      expect(
        screen.getByRole("heading", { name: UNAVAILABLE_HEADING })
      ).toBeInTheDocument()
    );
    await user.selectOptions(screen.getByLabelText(AREA_LABEL), "FR");
    expect(
      screen.queryByRole("heading", { name: UNAVAILABLE_HEADING })
    ).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("renders the unavailable heading and retry instruction in the existing status region", async () => {
    const user = userEvent.setup();
    mockUnavailable();
    render(<AvailabilityForm />);
    await selectAreaAndGoal(user);
    await user.click(screen.getByRole("button", { name: "Check availability" }));
    await waitFor(() =>
      expect(
        screen.getByRole("heading", { name: UNAVAILABLE_HEADING })
      ).toBeInTheDocument()
    );
    expect(screen.getByText(UNAVAILABLE_COPY)).toBeVisible();
    const status = screen.getByRole("status");
    expect(
      within(status).getByRole("heading", { name: UNAVAILABLE_HEADING })
    ).toBeInTheDocument();
    expect(within(status).getByText(UNAVAILABLE_COPY)).toBeVisible();
    expect(status.querySelector("[aria-live]")).toBeNull();
    expect(screen.getAllByRole("status")).toHaveLength(1);
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("renders the structured location blocker in the existing negative state", async () => {
    const user = userEvent.setup();
    checkAvailability.mockImplementation(async () => ({
      area: "DE",
      type: "ACCESS",
      kind: "unsupported",
      blockers: [
        {
          code: "LOCATION_UNRESOLVED",
          severity: "blocking",
          message: LOCATION_DETAIL,
        },
      ],
    }));
    render(<AvailabilityForm />);
    await selectAreaAndGoal(user);
    await user.click(screen.getByRole("button", { name: "Check availability" }));

    const detail = await screen.findByText(LOCATION_DETAIL);
    expect(detail).toBeVisible();
    expect(screen.getByTestId("route-negative-state")).toHaveAttribute(
      "data-kind",
      "unsupported-region"
    );
    expect(within(screen.getByRole("status")).getByText(LOCATION_DETAIL)).toBeVisible();
    expect(screen.getAllByRole("status")).toHaveLength(1);
  });

  it("labels the ready result section with a useId-based heading id", async () => {
    const user = userEvent.setup();
    checkAvailability.mockImplementation(async () => ({
      area: "DE",
      type: "ACCESS",
      kind: "ready",
      jurisdiction: "Germany",
      voluntary: false,
      practice: false,
      truncated: false,
      choices: [
        {
          type: "ACCESS",
          count: 2,
          reviewDue: 0,
          channelCounts: { EMAIL: 2 },
          examples: [
            {
              name: "Example Broker",
              channel: "EMAIL",
              reviewDue: false,
              requirement: null,
            },
          ],
        },
      ],
    }));
    render(<AvailabilityForm />);
    await selectAreaAndGoal(user);
    await user.click(screen.getByRole("button", { name: "Check availability" }));
    const heading = await screen.findByRole("heading", {
      name: "2 reviewed routes available",
    });
    expect(heading.id).toBeTruthy();
    expect(heading.id).not.toBe("availability-heading");
    const section = heading.closest("section");
    expect(section).not.toBeNull();
    expect(section).toHaveAttribute("aria-labelledby", heading.id);
  });

  it("shows the voluntary requests copy when the result is voluntary", async () => {
    const user = userEvent.setup();
    checkAvailability.mockImplementation(async () => ({
      area: "US-WY",
      type: "ACCESS",
      kind: "ready",
      jurisdiction: "United States — voluntary requests",
      voluntary: true,
      practice: false,
      truncated: false,
      choices: [
        {
          type: "ACCESS",
          count: 2,
          reviewDue: 0,
          channelCounts: { EMAIL: 2 },
          examples: [
            {
              name: "Example Broker",
              channel: "EMAIL",
              reviewDue: false,
              requirement: null,
            },
          ],
        },
      ],
    }));
    render(<AvailabilityForm />);
    await selectAreaAndGoal(user, "US-WY");
    await user.click(screen.getByRole("button", { name: "Check availability" }));
    const copy = await screen.findByText(VOLUNTARY_COPY);
    expect(copy).toBeVisible();
  });
});
