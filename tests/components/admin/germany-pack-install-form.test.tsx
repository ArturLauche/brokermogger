import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { GermanyPackInstallForm } from "@/components/admin/germany-pack-install-form";
import type {
  GermanyPackActionState,
  GermanyPackResultSummary,
} from "@/lib/catalogue/packs/germanyResult";

const preview = "b".repeat(64);

function summary(
  overrides: Partial<GermanyPackResultSummary> = {}
): GermanyPackResultSummary {
  return {
    status: "eligible",
    backfill: {
      status: "pending",
      missing: ["az-direct"],
      previewCommand: "npx tsx scripts/backfill-broker-routes.ts",
    },
    target: "db-0123456789ab",
    preview,
    reason: null,
    create: ["az-direct"],
    preserve: ["existing-broker"],
    templates: [
      { key: "de.postal-suppression", outcome: "create", reason: null },
      { key: "de.erase", outcome: "blocked", reason: "Retired locally" },
    ],
    ...overrides,
  };
}

describe("GermanyPackInstallForm", () => {
  it("shows the preview summary and submits the exact token on apply", async () => {
    const user = userEvent.setup();
    const action = vi.fn(async (_previous: GermanyPackActionState, data: FormData) => {
      if (data.get("intent") === "preview") {
        return {
          status: "preview",
          message: "Review the proposed changes on db-0123456789ab.",
          result: summary(),
        } satisfies GermanyPackActionState;
      }
      return {
        status: "success",
        message: "The previewed changes were applied. New brokers remain inactive.",
        result: summary({ status: "applied", preview: null }),
      } satisfies GermanyPackActionState;
    });
    render(<GermanyPackInstallForm pack="germany" action={action} />);

    await user.click(screen.getByRole("button", { name: "Preview changes" }));
    expect(await screen.findByText("db-0123456789ab")).toBeVisible();
    expect(screen.getByText("npx tsx scripts/backfill-broker-routes.ts")).toBeVisible();
    expect(screen.getByText("Create inactive broker: az-direct")).toBeVisible();
    expect(
      screen.getByText("Preserve existing broker record: existing-broker")
    ).toBeVisible();
    expect(screen.getByText(/Template blocked: de.erase/)).toHaveTextContent(
      "Retired locally"
    );

    const apply = screen.getByRole("button", { name: "Apply previewed changes" });
    await user.click(apply);
    await waitFor(() => expect(action).toHaveBeenCalledTimes(2));
    const applyData = action.mock.calls[1]![1] as FormData;
    expect(applyData.get("pack")).toBe("germany");
    expect(applyData.get("intent")).toBe("apply");
    expect(applyData.get("preview")).toBe(preview);
    expect(await screen.findByText(/New brokers remain inactive/)).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Apply previewed changes" })
    ).not.toBeInTheDocument();
  });

  it("shows importer failures as an alert and does not offer apply", async () => {
    const user = userEvent.setup();
    const action = vi.fn(
      async () =>
        ({
          status: "error",
          message: "Run a new dry run.",
          result: summary({
            status: "stale",
            preview: null,
            reason: "Run a new dry run.",
          }),
        }) satisfies GermanyPackActionState
    );
    render(<GermanyPackInstallForm pack="germany-postal-rights" action={action} />);
    await user.click(screen.getByRole("button", { name: "Preview changes" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Run a new dry run.");
    expect(
      screen.queryByRole("button", { name: "Apply previewed changes" })
    ).not.toBeInTheDocument();
  });

  it("disables the operation while the action is pending", async () => {
    const user = userEvent.setup();
    let finish!: (state: GermanyPackActionState) => void;
    const action = vi.fn(
      () =>
        new Promise<GermanyPackActionState>((resolve) => {
          finish = resolve;
        })
    );
    render(<GermanyPackInstallForm pack="germany" action={action} />);
    const button = screen.getByRole("button", { name: "Preview changes" });
    await user.click(button);
    expect(button).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent(
      "No broker request is being sent"
    );
    finish({ status: "success", message: "Already current.", result: null });
    await waitFor(() => expect(button).toBeEnabled());
  });
});
