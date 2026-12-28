import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ProfileFields } from "@/components/profiles/profile-fields";

const values: ProfileFields = {
  displayName: "Personal profile",
  legalName: "Alex Example",
  contactEmail: "alex@example.com",
  countryCode: "DE",
  region: "",
  residencyConfirmed: "true",
};

describe("ProfileFields", () => {
  it("threads the country error into the country select with hint and error linkage", () => {
    render(
      <ProfileFields
        values={values}
        errors={{ countryCode: "Select a supported country" }}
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

  it("keeps threading the region error to the region control", () => {
    render(
      <ProfileFields
        values={{ ...values, countryCode: "US" }}
        errors={{ region: "Select your state" }}
      />
    );
    const regionSelect = screen.getByLabelText("State or District of Columbia");
    expect(regionSelect).toHaveAttribute("aria-invalid", "true");
    expect(regionSelect).toHaveAttribute("name", "region");
    const error = screen.getByText("Select your state");
    expect(error).toBeVisible();
    expect(regionSelect.getAttribute("aria-describedby")?.split(" ")).toContain(error.id);
  });

  it("renders no country error when the countryCode error is absent", () => {
    render(<ProfileFields values={values} errors={{}} />);
    const countrySelect = screen.getByLabelText("Country of residence");
    expect(countrySelect).toHaveAttribute("aria-invalid", "false");
    expect(screen.queryByText("Select a supported country")).not.toBeInTheDocument();
  });
});
