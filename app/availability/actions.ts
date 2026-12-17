"use server";

import {
  availableBrokerChoices,
  getInitialBrokerContext,
  listBrokersForChoice,
  selectBrokerChoiceContext,
} from "@/lib/db/repositories/catalog";
import { isAppError } from "@/lib/core/errors";
import { COUNTRY_NAMES } from "@/lib/jurisdiction/types";
import { US_STATES } from "@/lib/jurisdiction/locations";
import { readGoal, type RequestGoal } from "@/lib/requests/goals";
import { formString } from "@/lib/validation/form";

type Availability = {
  area: string;
  type: RequestGoal;
} & (
  | { kind: "unsupported" | "unavailable" }
  | ({
      kind: "ready";
      jurisdiction: string;
      practice: boolean;
      voluntary: boolean;
    } & Awaited<ReturnType<typeof availableBrokerChoices>>)
);

export async function checkAvailability(
  _previous: Availability | null,
  data: FormData
): Promise<Availability | null> {
  const type = readGoal(formString(data, "type"));
  const area = formString(data, "area");
  const region = area.startsWith("US-") ? area.slice(3) : null;
  if (
    !type ||
    !(region !== null
      ? Object.hasOwn(US_STATES, region)
      : area !== "US" && Object.hasOwn(COUNTRY_NAMES, area))
  )
    return null;

  try {
    // This only resolves a hypothetical place. It cannot confirm residency
    // or create a session, profile, draft, mailbox or identification record.
    const initial = await getInitialBrokerContext(
      {
        countryCode: region ? "US" : area,
        region,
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
    return {
      area,
      type,
      kind:
        isAppError(error) && error.code === "VALIDATION_FAILED"
          ? "unsupported"
          : "unavailable",
    };
  }
}
