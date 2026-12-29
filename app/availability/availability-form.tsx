"use client";

import { useActionState, useId, useMemo, useState } from "react";
import Link from "next/link";
import type { RequestChannel } from "@prisma/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  CHANNEL_EXPECTATION,
  RouteNegativeState,
} from "@/components/common/route-negative-state";
import { COUNTRY_NAMES } from "@/lib/jurisdiction/types";
import { CA_PROVINCES, US_STATES } from "@/lib/jurisdiction/locations";
import { foldLocationText } from "@/lib/locations/normalize";
import { goalPath, REQUEST_GOALS, readGoal } from "@/lib/requests/goals";
import { REQUEST_CHANNEL_LABELS } from "@/lib/requests/labels";
import { checkAvailability } from "./actions";

const selectStyle =
  "min-h-11 w-full min-w-0 rounded-md border border-input bg-card px-2.5 text-sm pointer-fine:md:min-h-9";

type Result = NonNullable<Awaited<ReturnType<typeof checkAvailability>>>;

const COUNTRY_OPTIONS = Object.entries(COUNTRY_NAMES)
  .filter(([code]) => code !== "US")
  .sort((a, b) => a[1].localeCompare(b[1], "en"))
  .map(([code, name]) => ({
    value: code,
    label: name,
    search: foldLocationText(`${name} ${code}`),
  }));

const US_STATE_OPTIONS = Object.entries(US_STATES).map(([code, name]) => ({
  value: `US-${code}`,
  label: `${name}, US`,
  search: foldLocationText(`${name} us-${code} united states ${code}`),
}));

const CA_PROVINCE_OPTIONS = Object.entries(CA_PROVINCES).map(([code, name]) => ({
  value: `CA-${code}`,
  label: `${name}, Canada`,
  search: foldLocationText(`${name} ca-${code} canada ${code}`),
}));

const AREA_SEARCH = new Map(
  [...COUNTRY_OPTIONS, ...US_STATE_OPTIONS, ...CA_PROVINCE_OPTIONS].map(
    ({ value, search }) => [value, search]
  )
);

export function AvailabilityForm() {
  const idPrefix = useId();
  const areaSearchId = `${idPrefix}-area-search`;
  const areaSearchCountId = `${idPrefix}-area-search-count`;
  const areaId = `${idPrefix}-area`;
  const areaHintId = `${idPrefix}-area-hint`;
  const areaNoMatchesId = `${idPrefix}-area-no-matches`;
  const goalId = `${idPrefix}-goal`;
  const goalHintId = `${idPrefix}-goal-hint`;
  const [result, check, pending] = useActionState(checkAvailability, null);
  const [goal, setGoal] = useState(result?.type ?? "");
  const [area, setArea] = useState(result?.area ?? "");
  const [areaQuery, setAreaQuery] = useState("");
  const current = result?.area === area && result.type === goal ? result : null;

  const normalizedQuery = foldLocationText(areaQuery.trim());
  const filteredCountries = useMemo(
    () =>
      normalizedQuery
        ? COUNTRY_OPTIONS.filter((opt) => opt.search.includes(normalizedQuery))
        : COUNTRY_OPTIONS,
    [normalizedQuery]
  );
  const filteredUsStates = useMemo(
    () =>
      normalizedQuery
        ? US_STATE_OPTIONS.filter((opt) => opt.search.includes(normalizedQuery))
        : US_STATE_OPTIONS,
    [normalizedQuery]
  );
  const filteredCaProvinces = useMemo(
    () =>
      normalizedQuery
        ? CA_PROVINCE_OPTIONS.filter((opt) => opt.search.includes(normalizedQuery))
        : CA_PROVINCE_OPTIONS,
    [normalizedQuery]
  );
  const totalMatches =
    filteredCountries.length + filteredUsStates.length + filteredCaProvinces.length;
  const showNoMatches = normalizedQuery.length > 0 && totalMatches === 0;

  return (
    <>
      <form
        action={check}
        onReset={(event) => event.preventDefault()}
        className="mt-7 grid min-w-0 items-start gap-4 border-y py-5 sm:grid-cols-2"
        aria-busy={pending}
      >
        <div className="min-w-0 space-y-2">
          <Label htmlFor={areaSearchId}>Find your region</Label>
          <Input
            id={areaSearchId}
            type="search"
            value={areaQuery}
            onChange={(event) => {
              const query = event.target.value;
              setAreaQuery(query);
              if (
                area &&
                !AREA_SEARCH.get(area)?.includes(foldLocationText(query.trim()))
              ) {
                setArea("");
              }
            }}
            placeholder="Filter countries, US states, or Canadian provinces…"
            aria-describedby={areaSearchCountId}
          />
          <Label htmlFor={areaId} className="block pt-1">
            Country, US state, or Canadian province
          </Label>
          <select
            className={selectStyle}
            id={areaId}
            name="area"
            required
            value={area}
            onChange={(event) => setArea(event.target.value)}
            aria-describedby={
              showNoMatches
                ? `${areaHintId} ${areaSearchCountId} ${areaNoMatchesId}`
                : `${areaHintId} ${areaSearchCountId}`
            }
          >
            <option value="">Choose a location</option>
            {filteredCountries.length > 0 && (
              <optgroup label="Countries & territories">
                {filteredCountries.map((opt) => (
                  <option value={opt.value} key={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </optgroup>
            )}
            {filteredUsStates.length > 0 && (
              <optgroup label="United States">
                {filteredUsStates.map((opt) => (
                  <option value={opt.value} key={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </optgroup>
            )}
            {filteredCaProvinces.length > 0 && (
              <optgroup label="Canada (provinces & territories)">
                {filteredCaProvinces.map((opt) => (
                  <option value={opt.value} key={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          {showNoMatches && (
            <p id={areaNoMatchesId} className="text-sm text-destructive">
              No locations match this filter. Clear or change the search.
            </p>
          )}
          <p id={areaSearchCountId} className="sr-only" aria-live="polite">
            {totalMatches} {totalMatches === 1 ? "location" : "locations"} shown
          </p>
          <p id={areaHintId} className="text-sm text-muted-foreground">
            Start with where you live. This only checks the reviewed catalogue for that
            region.
          </p>
        </div>
        <div className="min-w-0 space-y-2">
          <Label htmlFor={goalId}>I want to</Label>
          <select
            className={selectStyle}
            id={goalId}
            name="type"
            required
            value={goal}
            onChange={(event) => setGoal(event.target.value)}
            aria-describedby={goalHintId}
          >
            <option value="">Choose a goal</option>
            {Object.entries(REQUEST_GOALS).map(([type, label]) => (
              <option value={type} key={type}>
                {label}
              </option>
            ))}
          </select>
          <p id={goalHintId} className="text-sm text-muted-foreground">
            Then choose what you want to do, in everyday words.
          </p>
        </div>
        <div className="sm:col-span-2">
          <Button type="submit" className="w-fit max-w-full" disabled={pending}>
            {pending ? "Checking…" : "Check availability"}
          </Button>
        </div>
      </form>
      <div role="status" aria-atomic="true" className="min-w-0 py-6">
        {pending
          ? "Checking reviewed routes on this instance…"
          : current && <AvailabilityResult result={current} idPrefix={idPrefix} />}
      </div>
    </>
  );
}

function AvailabilityResult({ result, idPrefix }: { result: Result; idPrefix: string }) {
  const headingId = `${idPrefix}-availability-heading`;
  if (result.kind === "unavailable")
    return (
      <section
        className="space-y-2"
        aria-labelledby={`${idPrefix}-availability-unavailable-heading`}
      >
        <h2
          id={`${idPrefix}-availability-unavailable-heading`}
          className="font-heading text-xl font-semibold tracking-tight text-destructive"
        >
          Catalogue check unavailable
        </h2>
        <p className="max-w-prose text-sm leading-6 text-destructive">
          We couldn’t check the catalogue. Select ‘Check availability’ to try again before
          entering personal details.
        </p>
      </section>
    );
  if (result.kind !== "ready")
    return (
      <RouteNegativeState kind="unsupported-region" detail={result.blockers[0].message} />
    );
  const selected = result.choices.find(({ type }) => type === result.type);
  const alternatives = result.choices.filter(
    ({ type, count }) => type !== result.type && count > 0
  );
  const count = selected?.count ?? 0;
  const noRoute = !selected || (count === 0 && !result.truncated);
  const channelEntries = selected
    ? (Object.entries(selected.channelCounts) as [RequestChannel, number][]).filter(
        ([, n]) => n > 0
      )
    : [];

  return (
    <section className="space-y-4" aria-labelledby={headingId}>
      <div className="space-y-1">
        <p className="text-sm text-muted-foreground">
          {result.jurisdiction} · {REQUEST_GOALS[result.type]}
        </p>
        <h2 id={headingId} className="font-heading text-xl font-semibold tracking-tight">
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
            ? "Only your goal carries over. Confirm your residence after sign-in, then choose recipients. A route is not proof that a broker holds your data."
            : "This says nothing about who holds your data. A rule or sample letter alone does not mean you can contact a broker."}
          {selected?.reviewDue
            ? ` Source review is due for ${selected.reviewDue}. Check the instructions again before submitting.`
            : ""}
          {result.truncated
            ? " Results are partial. Browse the full directory after sign-in."
            : ""}
        </p>
      </div>
      {channelEntries.length > 0 && (
        <div
          className="flex flex-wrap gap-2"
          aria-label="Breakdown by submission channel"
        >
          {channelEntries.map(([channel, channelCount]) => (
            <Badge
              key={channel}
              variant="secondary"
              className="h-auto min-h-5 max-w-full shrink items-center py-0.5 text-left [overflow-wrap:anywhere] whitespace-normal tabular-nums"
            >
              {channelCount} {REQUEST_CHANNEL_LABELS[channel]}
            </Badge>
          ))}
        </div>
      )}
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
