"use client";

import { useId, useState } from "react";
import { COUNTRY_NAMES } from "@/lib/jurisdiction/types";
import {
  CA_PROVINCES,
  normalizeCanadaProvince,
  normalizeUsState,
  US_STATES,
} from "@/lib/jurisdiction/locations";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FieldError } from "./form-feedback";

export function LocationFields({
  countryCode,
  region,
  error,
  countryError,
  resetKey,
}: {
  countryCode: string;
  region: string;
  error?: string | undefined;
  countryError?: string | undefined;
  resetKey?: string | number | undefined;
}) {
  const idPrefix = useId();
  const countryId = `${idPrefix}-country`;
  const countryHintId = `${idPrefix}-country-hint`;
  const countryErrorId = `${idPrefix}-country-error`;
  const regionId = `${idPrefix}-region`;
  const regionErrorId = `${idPrefix}-region-error`;
  const [country, setCountry] = useState(countryCode);
  const [selectedState, setSelectedState] = useState(() =>
    countryCode === "CA"
      ? (normalizeCanadaProvince(region) ?? "")
      : (normalizeUsState(region) ?? "")
  );
  const [prevProps, setPrevProps] = useState({ countryCode, region, resetKey });

  if (
    prevProps.countryCode !== countryCode ||
    prevProps.region !== region ||
    prevProps.resetKey !== resetKey
  ) {
    setPrevProps({ countryCode, region, resetKey });
    setCountry(countryCode);
    setSelectedState(
      countryCode === "CA"
        ? (normalizeCanadaProvince(region) ?? "")
        : (normalizeUsState(region) ?? "")
    );
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="space-y-2">
        <Label htmlFor={countryId}>Country of residence</Label>
        <select
          id={countryId}
          name="countryCode"
          value={country}
          onChange={(event) => {
            const nextCountry = event.target.value;
            setCountry(nextCountry);
            if (nextCountry === "US") {
              setSelectedState(
                nextCountry === countryCode ? (normalizeUsState(region) ?? "") : ""
              );
            } else if (nextCountry === "CA") {
              setSelectedState(
                nextCountry === countryCode ? (normalizeCanadaProvince(region) ?? "") : ""
              );
            }
          }}
          aria-invalid={Boolean(countryError)}
          aria-describedby={`${countryHintId} ${countryErrorId}`}
          className="h-11 w-full rounded-md border border-input bg-card px-3 text-base md:h-9 md:text-sm"
        >
          {Object.entries(COUNTRY_NAMES)
            .sort((a, b) => a[1].localeCompare(b[1]))
            .map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
        </select>
        <p id={countryHintId} className="text-sm text-muted-foreground">
          Where you live determines which request rules may apply.
        </p>
        <FieldError id={countryErrorId} message={countryError} />
      </div>
      <div className="space-y-2">
        <Label htmlFor={regionId}>
          {country === "US"
            ? "State or District of Columbia"
            : country === "CA"
              ? "Province or territory (optional)"
              : "State or region (optional)"}
        </Label>
        {country === "US" ? (
          <select
            id={regionId}
            name="region"
            value={selectedState}
            onChange={(event) => setSelectedState(event.target.value)}
            required
            aria-invalid={Boolean(error)}
            aria-describedby={regionErrorId}
            className="h-11 w-full rounded-md border border-input bg-card px-3 text-base md:h-9 md:text-sm"
          >
            <option value="">Select a state</option>
            {Object.entries(US_STATES).map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </select>
        ) : country === "CA" ? (
          <select
            id={regionId}
            name="region"
            value={selectedState}
            onChange={(event) => setSelectedState(event.target.value)}
            aria-invalid={Boolean(error)}
            aria-describedby={regionErrorId}
            className="h-11 w-full rounded-md border border-input bg-card px-3 text-base md:h-9 md:text-sm"
          >
            <option value="">All Canada (federal PIPEDA)</option>
            {Object.entries(CA_PROVINCES).map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </select>
        ) : (
          <Input
            key={`${country}:${resetKey ?? ""}`}
            id={regionId}
            name="region"
            defaultValue={country === countryCode ? region : ""}
            maxLength={80}
            autoComplete="address-level1"
            aria-invalid={Boolean(error)}
            aria-describedby={regionErrorId}
          />
        )}
        <FieldError id={regionErrorId} message={error} />
      </div>
    </div>
  );
}
