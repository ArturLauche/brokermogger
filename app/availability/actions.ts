"use server";

import {
  availableBrokerChoices,
  getInitialBrokerContext,
  listBrokersForChoice,
  selectBrokerChoiceContext,
} from "@/lib/db/repositories/catalog";
import type { ResolutionState } from "@/lib/jurisdiction/types";
import { COUNTRY_NAMES } from "@/lib/jurisdiction/types";
import { CA_PROVINCES, US_STATES } from "@/lib/jurisdiction/locations";
import { readGoal, type RequestGoal } from "@/lib/requests/goals";
import { formString } from "@/lib/validation/form";

type Availability = {
  area: string;
  type: RequestGoal;
  state: ResolutionState;
} & (
  | { kind: "unsupported" | "unavailable" }
  | ({
      kind: "ready";
      jurisdiction: string;
      /** A scheduled statutory rule exists but is not yet in effect. */
      scheduledStatutory: boolean;
      practice: boolean;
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

export async function checkAvailability(
  _previous: Availability | null,
  data: FormData
): Promise<Availability | null> {
  const type = readGoal(formString(data, "type"));
  const area = formString(data, "area");
  const parsedArea = parseAvailabilityArea(area);
  if (!type || !parsedArea) return null;

  try {
    // This only resolves a hypothetical place. It cannot confirm residency
    // or create a session, profile, draft, mailbox or identification record.
    // The explicit preview purpose replaces the old hardcoded
    // residencyConfirmed: true, so the resolution never asserts residency.
    const initial = await getInitialBrokerContext(
      {
        countryCode: parsedArea.countryCode,
        region: parsedArea.region,
        residencyConfirmed: false,
        purpose: "availability-preview",
      },
      "current"
    );
    const resolved = initial.resolved;
    if (!resolved.jurisdiction) {
      // The resolver returns domain states instead of throwing:
      // valid-unsupported here (unconfirmed-residency cannot fire for an
      // explicit preview).
      return { area, type, kind: "unsupported", state: resolved.state };
    }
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
      jurisdiction: resolved.jurisdiction.name,
      state: resolved.state,
      // Derived from basis metadata on the latest scheduled versions, never
      // from jurisdiction codes: US-AL/LA/OK drafts, pre-commencement IN DPDP
      // and future US-DE/UT revisions all surface here.
      scheduledStatutory: resolved.scheduledRules.some(
        (rule) => rule.basis === "STATUTORY"
      ),
      ...available,
      practice: practice.items.length > 0,
    };
  } catch {
    // The pure resolver never throws for domain states, so anything escaping
    // here is an infrastructure failure, not a domain answer.
    return { area, type, kind: "unavailable", state: "infrastructure-unavailable" };
  }
}
