import Link from "next/link";
import type { RequestChannel } from "@prisma/client";
import type { BrokerChoiceMode } from "@/lib/brokers/choices";
import type { availableBrokerChoices } from "@/lib/db/repositories/catalog";
import {
  goalPath,
  readGoal,
  REQUEST_GOALS,
  type RequestGoal,
} from "@/lib/requests/goals";
import { REQUEST_TYPE_LABELS } from "@/lib/requests/labels";
import { CHANNEL_EXPECTATION, RouteNegativeState } from "./route-negative-state";

type Availability = Awaited<ReturnType<typeof availableBrokerChoices>>;

/** Use the full channel counts; the three sample brokers can all use the same method. */
export function RouteSummary({
  availability,
  mode,
  linkGoals = false,
  practiceGoal,
}: {
  availability: Availability;
  mode: BrokerChoiceMode;
  linkGoals?: boolean;
  practiceGoal?: RequestGoal | null;
}) {
  const { choices, truncated } = availability;
  const ways = choices.filter(({ count }) => count > 0);
  const practice = mode === "practice";
  if (!ways.length) {
    if (truncated)
      return (
        <p className="text-sm">
          No matches in the first part of the catalogue. Choose a goal to browse more
          results.
        </p>
      );
    if (practice)
      return (
        <p className="text-sm">No fictional brokers are available for this location.</p>
      );
    return (
      <RouteNegativeState
        kind="no-approved-route"
        headingLevel={3}
        practiceGoal={practiceGoal ?? null}
      />
    );
  }
  return (
    <>
      <p className="max-w-prose text-sm leading-6 text-muted-foreground">
        {practice
          ? "These fictional brokers are for practice. No real broker will be contacted."
          : "These routes match your confirmed residence. Preparing a draft sends nothing. You approve each email separately and submit manual requests yourself."}
        {truncated && " Results cover only the first part of the catalogue."}
      </p>
      <ul className="min-w-0 divide-y border-y text-sm">
        {ways.map(({ type, count, channelCounts }) => {
          const goal = readGoal(type);
          const channels = (Object.keys(channelCounts) as RequestChannel[]).filter(
            (channel) => (channelCounts[channel] ?? 0) > 0
          );
          return (
            <li key={type} className="min-w-0 py-2.5">
              {linkGoals && goal ? (
                <Link
                  prefetch={false}
                  className="inline-flex min-h-11 items-center font-medium underline underline-offset-4 pointer-fine:md:min-h-9"
                  href={goalPath("/requests/new", goal, mode)}
                >
                  {REQUEST_GOALS[goal]}
                </Link>
              ) : (
                <p className="font-medium">
                  {goal ? REQUEST_GOALS[goal] : REQUEST_TYPE_LABELS[type]}
                </p>
              )}
              <p className="text-muted-foreground">
                {truncated && "At least "}
                {count} {practice ? "practice" : "reviewed"}{" "}
                {count === 1 ? "route" : "routes"}
                {!practice && channels.length > 0
                  ? ` · ${channels.map((channel) => CHANNEL_EXPECTATION[channel]).join(" ")}`
                  : null}
              </p>
            </li>
          );
        })}
      </ul>
    </>
  );
}
