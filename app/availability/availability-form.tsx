"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  CHANNEL_EXPECTATION,
  RouteNegativeState,
} from "@/components/common/route-negative-state";
import { COUNTRY_NAMES } from "@/lib/jurisdiction/types";
import { US_STATES } from "@/lib/jurisdiction/locations";
import { goalPath, REQUEST_GOALS, readGoal } from "@/lib/requests/goals";
import { REQUEST_CHANNEL_LABELS } from "@/lib/requests/labels";
import { checkAvailability } from "./actions";

const selectStyle =
  "min-h-11 w-full min-w-0 rounded-md border border-input bg-card px-2.5 text-sm pointer-fine:md:min-h-9";

type Result = NonNullable<Awaited<ReturnType<typeof checkAvailability>>>;

export function AvailabilityForm() {
  const [result, check, pending] = useActionState(checkAvailability, null);
  const [goal, setGoal] = useState(result?.type ?? "");
  const [area, setArea] = useState(result?.area ?? "");
  const current = result?.area === area && result.type === goal ? result : null;
  return (
    <>
      <form
        action={check}
        onReset={(event) => event.preventDefault()}
        className="mt-7 grid min-w-0 items-end gap-4 border-y py-5 sm:grid-cols-2"
        aria-busy={pending}
      >
        <div className="min-w-0 space-y-2">
          <Label htmlFor="area">Country or US state</Label>
          <select
            className={selectStyle}
            id="area"
            name="area"
            required
            value={area}
            onChange={(event) => setArea(event.target.value)}
            aria-describedby="area-hint"
          >
            <option value="">Choose a location</option>
            {Object.entries(COUNTRY_NAMES)
              .filter(([code]) => code !== "US")
              .sort((a, b) => a[1].localeCompare(b[1], "en"))
              .map(([code, name]) => (
                <option value={code} key={code}>
                  {name}
                </option>
              ))}
            <optgroup label="United States">
              {Object.entries(US_STATES).map(([code, name]) => (
                <option value={`US-${code}`} key={code}>
                  {name}, US
                </option>
              ))}
            </optgroup>
          </select>
          <p id="area-hint" className="text-sm text-muted-foreground">
            Start with where you live. This only resolves the reviewed catalogue for that
            region.
          </p>
        </div>
        <div className="min-w-0 space-y-2">
          <Label htmlFor="goal">I want to</Label>
          <select
            className={selectStyle}
            id="goal"
            name="type"
            required
            value={goal}
            onChange={(event) => setGoal(event.target.value)}
            aria-describedby="goal-hint"
          >
            <option value="">Choose a goal</option>
            {Object.entries(REQUEST_GOALS).map(([type, label]) => (
              <option value={type} key={type}>
                {label}
              </option>
            ))}
          </select>
          <p id="goal-hint" className="text-sm text-muted-foreground">
            Then choose what you want to do, in everyday words.
          </p>
        </div>
        <Button type="submit" className="w-fit max-w-full" disabled={pending}>
          {pending ? "Checking…" : "Check availability"}
        </Button>
      </form>
      <div role="status" aria-atomic="true" className="min-w-0 py-6">
        {pending
          ? "Checking reviewed routes on this instance…"
          : current && <AvailabilityResult result={current} />}
      </div>
    </>
  );
}

function AvailabilityResult({ result }: { result: Result }) {
  if (result.kind === "unavailable")
    return (
      <p>We couldn’t check the catalogue. Try again before entering personal details.</p>
    );
  if (result.kind !== "ready") return <RouteNegativeState kind="unsupported-region" />;
  const selected = result.choices.find(({ type }) => type === result.type);
  const alternatives = result.choices.filter(
    ({ type, count }) => type !== result.type && count > 0
  );
  const count = selected?.count ?? 0;
  const noRoute = !selected || count === 0;
  return (
    <section className="space-y-4" aria-labelledby="availability-heading">
      <div className="space-y-1">
        <p className="text-sm text-muted-foreground">
          {result.jurisdiction} · {REQUEST_GOALS[result.type]}
        </p>
        <h2
          id="availability-heading"
          className="font-heading text-xl font-semibold tracking-tight"
        >
          {!selected
            ? "No rule and letter for this goal"
            : count
              ? `${result.truncated ? "At least " : ""}${count} reviewed ${count === 1 ? "route" : "routes"} available`
              : result.truncated
                ? "No matches in the first part of the catalogue"
                : "No reviewed route is active here"}
        </h2>
        <p className="max-w-prose text-sm leading-6 text-muted-foreground">
          {count
            ? "Only your goal carries over. Confirm your residence after sign-in, then choose a recipient. A route is not proof that the broker has your data."
            : "This says nothing about who holds your data. A rule or sample letter alone does not mean you can contact a broker."}
          {selected?.reviewDue
            ? ` Source review is due for ${selected.reviewDue}. Check the instructions again before submitting.`
            : ""}
          {result.truncated
            ? " Results are partial. Browse the full directory after sign-in."
            : ""}
        </p>
      </div>
      {noRoute ? (
        // The existing practice button below already covers the case where
        // fictional brokers exist, so no second practice link is rendered here.
        <RouteNegativeState kind="no-approved-route" headingLevel={3} />
      ) : null}
      {result.voluntary && (
        <p className="text-sm">
          Voluntary requests only. No state-specific right is assumed.
        </p>
      )}
      {selected && selected.examples.length > 0 && (
        <ul aria-label="Reviewed routes" className="min-w-0 divide-y border-y text-sm">
          {selected.examples.map((example, index) => (
            <li className="py-2.5" key={index}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <strong className="font-medium wrap-anywhere">{example.name}</strong>
                <span className="text-muted-foreground">
                  {REQUEST_CHANNEL_LABELS[example.channel]}
                </span>
              </div>
              <p className="text-muted-foreground">
                {CHANNEL_EXPECTATION[example.channel]}
              </p>
              {example.requirement && <p>{example.requirement}</p>}
              {example.reviewDue && <p>Source review due</p>}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-3">
        {selected && (count > 0 || result.truncated) && (
          <Button asChild>
            <Link prefetch={false} href={goalPath("/onboarding", result.type, null)}>
              Continue with this goal
            </Link>
          </Button>
        )}
        {result.practice && (
          <Button asChild variant="outline">
            <Link
              prefetch={false}
              href={goalPath("/onboarding", result.type, "practice")}
            >
              Practise with fictional brokers
            </Link>
          </Button>
        )}
      </div>
      {alternatives.length > 0 && (
        <div className="space-y-2 border-t pt-4 text-sm">
          <h3 className="font-medium">Other goals for this location</h3>
          <ul className="divide-y">
            {alternatives.map(({ type, count, reviewDue }) => {
              const goal = readGoal(type);
              return (
                goal && (
                  <li key={type}>
                    <Link
                      prefetch={false}
                      className="flex min-h-11 flex-wrap items-center justify-between gap-2 py-2 underline underline-offset-4"
                      href={goalPath("/onboarding", goal, null)}
                    >
                      {REQUEST_GOALS[goal]}
                      <span className="tabular-nums">
                        {count}
                        {result.truncated && "+"} {count === 1 ? "route" : "routes"}
                        {reviewDue > 0 && " · review due"}
                      </span>
                    </Link>
                  </li>
                )
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
