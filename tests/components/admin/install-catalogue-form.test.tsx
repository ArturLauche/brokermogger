import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import {
  InstallCatalogueForm,
  type InstallCatalogueState,
} from "@/components/admin/install-catalogue-form";

describe("InstallCatalogueForm", () => {
  it("renders the contract button with its testid and keeps the label while pending", async () => {
    const user = userEvent.setup();
    let finish!: (state: InstallCatalogueState) => void;
    const action = vi.fn(
      (_previous: InstallCatalogueState, _data: FormData) =>
        new Promise<InstallCatalogueState>((resolve) => {
          finish = resolve;
        })
    );
    render(<InstallCatalogueForm action={action} />);
    const button = screen.getByTestId("install-catalogue-button");
    expect(button).toHaveAccessibleName("Install reviewed catalogue");
    await user.click(button);
    expect(action).toHaveBeenCalledTimes(1);
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleName("Install reviewed catalogue");
    expect(screen.getByRole("status")).toHaveTextContent(/Installing/);
    finish({ status: "success", message: "Catalogue installed." });
    await waitFor(() => expect(button).toBeEnabled());
  });

  it("announces the success message through a single status region", async () => {
    const user = userEvent.setup();
    const action = vi.fn(async () => ({
      status: "success" as const,
      message: "Reviewed catalogue installed.",
    }));
    render(<InstallCatalogueForm action={action} />);
    await user.click(screen.getByTestId("install-catalogue-button"));
    const statuses = await screen.findAllByRole("status");
    expect(statuses).toHaveLength(1);
    expect(statuses[0]).toHaveTextContent("Reviewed catalogue installed.");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("announces failures through an alert and keeps the button usable", async () => {
    const user = userEvent.setup();
    const action = vi.fn(async () => ({
      status: "error" as const,
      message: "The catalogue conflicts with local changes.",
    }));
    render(<InstallCatalogueForm action={action} />);
    await user.click(screen.getByTestId("install-catalogue-button"));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The catalogue conflicts with local changes."
    );
    expect(screen.getByTestId("install-catalogue-button")).toBeEnabled();
  });
});
