import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { LocationFields } from "@/components/common/location-fields";

describe("LocationFields", () => {
  it("selects the saved province when a Canadian profile uses its accented name", () => {
    render(<LocationFields countryCode="CA" region="Québec" />);
    expect(screen.getByLabelText("Province or territory (optional)")).toHaveValue("QC");
  });

  it("replaces edited free text when the parent loads a different region in the same country", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<LocationFields countryCode="DE" region="Bavaria" />);
    const region = screen.getByLabelText("State or region (optional)");
    await user.clear(region);
    await user.type(region, "Berlin");
    rerender(<LocationFields countryCode="DE" region="Bavaria" error="Check region" />);
    expect(screen.getByLabelText("State or region (optional)")).toHaveValue("Berlin");
    rerender(<LocationFields countryCode="DE" region="Hesse" />);
    expect(screen.getByLabelText("State or region (optional)")).toHaveValue("Hesse");
  });

  it("syncs country and normalized US state when parent props reset", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<LocationFields countryCode="US" region="California" />);

    expect(screen.getByLabelText("Country of residence")).toHaveValue("US");
    expect(screen.getByLabelText("State or District of Columbia")).toHaveValue("CA");

    await user.selectOptions(
      screen.getByLabelText("State or District of Columbia"),
      "NY"
    );
    expect(screen.getByLabelText("State or District of Columbia")).toHaveValue("NY");

    rerender(<LocationFields countryCode="DE" region="" />);
    expect(screen.getByLabelText("Country of residence")).toHaveValue("DE");
    expect(screen.getByLabelText("State or region (optional)")).toHaveValue("");

    await user.selectOptions(screen.getByLabelText("Country of residence"), "US");
    expect(screen.getByLabelText("State or District of Columbia")).toHaveValue("");
  });

  it("resets controlled state when resetKey increments even if countryCode and region match initial values", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <LocationFields countryCode="US" region="" resetKey={0} />
    );

    await user.selectOptions(
      screen.getByLabelText("State or District of Columbia"),
      "CA"
    );
    expect(screen.getByLabelText("State or District of Columbia")).toHaveValue("CA");

    rerender(<LocationFields countryCode="US" region="" resetKey={1} />);
    expect(screen.getByLabelText("State or District of Columbia")).toHaveValue("");
  });

  it("associates the country hint and renders a linked country error", () => {
    render(
      <LocationFields
        countryCode="DE"
        region=""
        countryError="Select a supported country"
      />
    );
    const countrySelect = screen.getByLabelText("Country of residence");
    expect(countrySelect).toHaveAttribute("aria-invalid", "true");
    expect(countrySelect).toHaveAttribute("name", "countryCode");
    const hint = screen.getByText(
      "Where you live determines which request rules may apply."
    );
    const error = screen.getByText("Select a supported country");
    expect(error).toBeVisible();
    const describedBy = countrySelect.getAttribute("aria-describedby")?.split(" ") ?? [];
    expect(describedBy).toContain(hint.id);
    expect(describedBy).toContain(error.id);
  });

  it("keeps the country select valid and its error hidden without a country error", () => {
    render(<LocationFields countryCode="DE" region="" />);
    const countrySelect = screen.getByLabelText("Country of residence");
    expect(countrySelect).toHaveAttribute("aria-invalid", "false");
    const hint = screen.getByText(
      "Where you live determines which request rules may apply."
    );
    const describedBy = countrySelect.getAttribute("aria-describedby")?.split(" ") ?? [];
    expect(describedBy).toContain(hint.id);
    const errorId = describedBy.find((id) => id !== hint.id);
    expect(errorId).toBeTruthy();
    const errorElement = document.getElementById(errorId as string);
    expect(errorElement).not.toBeNull();
    expect(errorElement).not.toBeVisible();
  });

  it("marks the US region select invalid and links the region error", () => {
    render(<LocationFields countryCode="US" region="" error="Select your state" />);
    const regionSelect = screen.getByLabelText("State or District of Columbia");
    expect(regionSelect).toHaveAttribute("aria-invalid", "true");
    expect(regionSelect).toHaveAttribute("name", "region");
    const error = screen.getByText("Select your state");
    expect(error).toBeVisible();
    expect(regionSelect.getAttribute("aria-describedby")?.split(" ")).toContain(error.id);
  });

  it("marks the CA region select invalid when a region error is present", () => {
    render(<LocationFields countryCode="CA" region="" error="Select a province" />);
    const regionSelect = screen.getByLabelText("Province or territory (optional)");
    expect(regionSelect).toHaveAttribute("aria-invalid", "true");
    const error = screen.getByText("Select a province");
    expect(regionSelect.getAttribute("aria-describedby")?.split(" ")).toContain(error.id);
  });

  it("marks the free-text region input invalid and links the region error", () => {
    render(<LocationFields countryCode="DE" region="" error="Enter your region" />);
    const regionInput = screen.getByLabelText("State or region (optional)");
    expect(regionInput).toHaveAttribute("aria-invalid", "true");
    expect(regionInput).toHaveAttribute("name", "region");
    const error = screen.getByText("Enter your region");
    expect(error).toBeVisible();
    expect(regionInput.getAttribute("aria-describedby")?.split(" ")).toContain(error.id);
  });

  it("leaves the free-text region input valid without a region error", () => {
    render(<LocationFields countryCode="DE" region="Bavaria" />);
    expect(screen.getByLabelText("State or region (optional)")).toHaveAttribute(
      "aria-invalid",
      "false"
    );
  });

  it("gives two instances distinct ids while labels still resolve", () => {
    render(
      <>
        <LocationFields countryCode="US" region="" />
        <LocationFields countryCode="CA" region="" />
      </>
    );
    const countrySelects = screen.getAllByLabelText("Country of residence");
    expect(countrySelects).toHaveLength(2);
    const countryIds = countrySelects.map((select) => select.id);
    expect(new Set(countryIds).size).toBe(2);
    const countryLabels = screen.getAllByText("Country of residence");
    expect(countryLabels).toHaveLength(2);
    countryLabels.forEach((label, index) => {
      expect(label).toHaveAttribute("for", countryIds[index]);
    });
    const usRegion = screen.getByLabelText("State or District of Columbia");
    const caRegion = screen.getByLabelText("Province or territory (optional)");
    expect(usRegion.id).toBeTruthy();
    expect(caRegion.id).toBeTruthy();
    expect(usRegion.id).not.toBe(caRegion.id);
  });
});
