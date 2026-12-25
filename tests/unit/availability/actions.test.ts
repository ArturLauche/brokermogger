import { beforeEach, describe, expect, it, vi } from "vitest";

import { ValidationError } from "@/lib/core/errors";

const mocks = vi.hoisted(() => ({
  availableBrokerChoices: vi.fn(),
  getInitialBrokerContext: vi.fn(),
  listBrokersForChoice: vi.fn(),
  selectBrokerChoiceContext: vi.fn(),
}));

vi.mock("@/lib/db/repositories/catalog", () => mocks);

const { checkAvailability } = await import("@/app/availability/actions");

function form(area: string, type: string): FormData {
  const data = new FormData();
  data.set("area", area);
  data.set("type", type);
  return data;
}

beforeEach(() => {
  mocks.getInitialBrokerContext.mockReset();
});

describe("checkAvailability location blockers", () => {
  it.each(["US-XX", "CA-XX", "US", "ZZ"])(
    "returns a structured unresolved location for %s without querying the catalogue",
    async (area) => {
      expect(await checkAvailability(null, form(area, "OPT_OUT"))).toEqual({
        area,
        type: "OPT_OUT",
        kind: "unsupported",
        blockers: [
          {
            code: "LOCATION_UNRESOLVED",
            severity: "blocking",
            message: "Choose a country, US state, or Canadian province from the list.",
          },
        ],
      });
      expect(mocks.getInitialBrokerContext).not.toHaveBeenCalled();
    }
  );

  it("keeps an invalid goal as a null result", async () => {
    expect(await checkAvailability(null, form("DE", "__proto__"))).toBeNull();
    expect(mocks.getInitialBrokerContext).not.toHaveBeenCalled();
  });

  it.each(["", "   ", "X".repeat(33)])(
    "keeps a blank or overlong area as a null result",
    async (area) => {
      expect(await checkAvailability(null, form(area, "OPT_OUT"))).toBeNull();
      expect(mocks.getInitialBrokerContext).not.toHaveBeenCalled();
    }
  );

  it("maps a missing jurisdiction pack to the same structured blocker", async () => {
    mocks.getInitialBrokerContext.mockRejectedValueOnce(
      new ValidationError("No shipped pack")
    );

    expect(await checkAvailability(null, form("DE", "ACCESS"))).toEqual({
      area: "DE",
      type: "ACCESS",
      kind: "unsupported",
      blockers: [
        {
          code: "LOCATION_UNRESOLVED",
          severity: "blocking",
          message:
            "This instance has no reviewed jurisdiction pack for the selected location.",
        },
      ],
    });
  });

  it("keeps unexpected catalogue failures distinct from location blockers", async () => {
    mocks.getInitialBrokerContext.mockRejectedValueOnce(new Error("database offline"));

    expect(await checkAvailability(null, form("DE", "ACCESS"))).toEqual({
      area: "DE",
      type: "ACCESS",
      kind: "unavailable",
    });
  });
});
