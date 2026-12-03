import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { LocationFields } from "@/components/common/location-fields";

describe("LocationFields", () => {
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
});
