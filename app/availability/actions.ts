"use server";

import {
  availableBrokerChoices,
  getInitialBrokerContext,
  listBrokersForChoice,
  selectBrokerChoiceContext,
} from "@/lib/db/repositories/catalog";
import { isAppError } from "@/lib/core/errors";
import { blockerSeverity, type BlockerIssue } from "@/lib/brokers/blockers";
import { COUNTRY_NAMES } from "@/lib/jurisdiction/types";
import { CA_PROVINCES, US_STATES } from "@/lib/jurisdiction/locations";
import { readGoal, type RequestGoal } from "@/lib/requests/goals";
import { formString } from "@/lib/validation/form";

type Availability = {
  area: string;
  type: RequestGoal;
} & (
  | { kind: "unsupported"; blockers: [BlockerIssue] }
  | { kind: "unavailable" }
  | ({
      kind: "ready";
      jurisdiction: string;
      practice: boolean;
      voluntary: boolean;
    } & Awaited<ReturnType<typeof availableBrokerChoices>>)
);

function parseAvailabilityArea(
  area: string
): { countryCode: string; region: string | null } | null {
  if (area.startsWith("US-")) {
    const region = area.slice(3);
    return Object.hasOwn(US_STATES, region) ? { countryCode: "US", region } : null;
  }
  if (area.startsWith("CA-")) {
    const region = area.slice(3);
    return Object.hasOwn(CA_PROVINCES, region) ? { countryCode: "CA", region } : null;
  }
  if (area !== "US" && Object.hasOwn(COUNTRY_NAMES, area)) {
    return { countryCode: area, region: null };
  }
  return null;
}

function locationUnresolved(message: string): BlockerIssue {
  return {
    code: "LOCATION_UNRESOLVED",
    severity: blockerSeverity("LOCATION_UNRESOLVED"),
    message,
  };
}

export async function checkAvailability(
  _previous: Availability | null,
  data: FormData
): Promise<Availability | null> {
  const type = readGoal(formString(data, "type"));
  const area = formString(data, "area");
  if (!type || area.trim().length === 0 || area.length > 32) return null;
  const parsedArea = parseAvailabilityArea(area);
  if (!parsedArea) {
    return {
      area,
      type,
      kind: "unsupported",
      blockers: [
        locationUnresolved(
          "Choose a country, US state, or Canadian province from the list."
        ),
      ],
    };
  }

  try {
    // This only resolves a hypothetical place. It cannot confirm residency
    // or create a session, profile, draft, mailbox or identification record.
    const initial = await getInitialBrokerContext(
      {
        countryCode: parsedArea.countryCode,
        region: parsedArea.region,
        residencyConfirmed: true,
      },
      "current"
    );
    const context = initial.types.includes(type)
      ? await selectBrokerChoiceContext(initial, type)
      : null;
    const [available, practice] = await Promise.all([
      availableBrokerChoices(initial),
      listBrokersForChoice({ limit: 1 }, context, "practice"),
    ]);
    return {
      area,
      type,
      kind: "ready",
      jurisdiction: initial.resolved.jurisdiction.name,
      voluntary: initial.resolved.jurisdiction.code === "US-OTHER",
      ...available,
      practice: practice.items.length > 0,
    };
  } catch (error) {
    if (isAppError(error) && error.code === "VALIDATION_FAILED") {
      return {
        area,
        type,
        kind: "unsupported",
        blockers: [
          locationUnresolved(
            "This instance has no reviewed jurisdiction pack for the selected location."
          ),
        ],
      };
    }
    return { area, type, kind: "unavailable" };
  }
}
