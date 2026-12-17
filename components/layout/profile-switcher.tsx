"use client";

/**
 * Switches between the account holder profile and managed household profiles.
 *
 * Working on behalf of somebody else is a consequential state, so the current
 * profile is always spelled out: the trigger names the profile and says
 * whether it is your own data or a managed profile, and every entry carries
 * its consent status. Nothing here relies on colour.
 */
import type { ConsentStatus, ProfileKind } from "@prisma/client";
import { ChevronsUpDownIcon, UserIcon, UsersIcon } from "lucide-react";
import { useId, useState, useTransition } from "react";

import type { HouseholdInvitationUiState } from "@/lib/household/status";
import { StatusBadge } from "@/components/common/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

export interface ProfileSummary {
  id: string;
  displayName: string;
  kind: ProfileKind;
  consentStatus: ConsentStatus;
  invitation?: HouseholdInvitationUiState;
}

export interface ProfileSwitcherProps {
  profiles: readonly ProfileSummary[];
  activeProfileId: string | null;
  onProfileChange?: (id: string) => void | Promise<void>;
  className?: string;
}

function isSelfProfile(profile: ProfileSummary): boolean {
  return profile.kind === "SELF";
}

function ownershipLabel(profile: ProfileSummary): string {
  return isSelfProfile(profile) ? "Self" : "Managed";
}

export function ProfileSwitcher({
  profiles,
  activeProfileId,
  onProfileChange,
  className,
}: ProfileSwitcherProps) {
  const active = profiles.find((profile) => profile.id === activeProfileId) ?? null;
  const selfProfiles = profiles.filter(isSelfProfile);
  const managedProfiles = profiles.filter((profile) => !isSelfProfile(profile));
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState(false);
  const hintId = useId();

  function selectProfile(value: string) {
    if (value === activeProfileId || !onProfileChange) return;
    setError(false);
    startTransition(async () => {
      try {
        await onProfileChange(value);
      } catch {
        setError(true);
      }
    });
  }

  return (
    <div className="relative min-w-0">
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="outline"
            disabled={pending || profiles.length === 0}
            aria-busy={pending || undefined}
            aria-describedby={
              pending || error || profiles.length === 0 ? hintId : undefined
            }
            className={cn(
              "max-w-60 min-w-0 justify-between gap-1 px-2 py-1 text-[13px] sm:gap-2.5 sm:px-2.5 md:py-0.5",
              className
            )}
          >
            {active && isSelfProfile(active) ? (
              <UserIcon
                aria-hidden="true"
                className="hidden size-3.5 text-muted-foreground sm:block"
              />
            ) : (
              <UsersIcon
                aria-hidden="true"
                className="hidden size-3.5 text-muted-foreground sm:block"
              />
            )}
            <span
              aria-hidden="true"
              className="flex min-w-0 flex-1 flex-col items-start gap-0.5 text-left leading-tight min-[420px]:flex-row min-[420px]:items-center min-[420px]:gap-1.5"
            >
              <span
                title={active?.displayName}
                className="line-clamp-2 min-w-0 font-medium [overflow-wrap:anywhere]"
              >
                {pending
                  ? "Changing profile…"
                  : active
                    ? active.displayName
                    : "No profile selected"}
              </span>
              {active ? (
                <span className="shrink-0 rounded text-[11px] font-normal text-muted-foreground min-[420px]:bg-muted min-[420px]:px-1.5 min-[420px]:py-0.5">
                  {ownershipLabel(active)}
                </span>
              ) : null}
            </span>
            <span className="sr-only">
              {active
                ? `Active profile: ${active.displayName}, ${ownershipLabel(active)}. Change the active profile`
                : "No profile selected. Change the active profile"}
            </span>
            <ChevronsUpDownIcon aria-hidden="true" className="text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72 max-w-[calc(100vw-2rem)]">
          <DropdownMenuRadioGroup
            value={activeProfileId ?? ""}
            onValueChange={selectProfile}
          >
            {selfProfiles.length > 0 ? (
              <>
                <DropdownMenuLabel>Your own profile</DropdownMenuLabel>
                {selfProfiles.map((profile) => (
                  <ProfileEntry key={profile.id} profile={profile} />
                ))}
              </>
            ) : null}
            {managedProfiles.length > 0 ? (
              <>
                {selfProfiles.length > 0 ? <DropdownMenuSeparator /> : null}
                <DropdownMenuLabel>Managed household profiles</DropdownMenuLabel>
                {managedProfiles.map((profile) => (
                  <ProfileEntry key={profile.id} profile={profile} />
                ))}
              </>
            ) : null}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      {error ? (
        <p
          id={hintId}
          role="alert"
          className="absolute top-full right-0 z-40 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-lg border bg-popover p-3 text-sm leading-6 text-popover-foreground shadow-sm"
        >
          The profile could not be changed. Your previous profile is still selected. Open
          the menu to try again.
        </p>
      ) : (
        <span id={hintId} role={pending ? "status" : undefined} className="sr-only">
          {pending
            ? "Changing the active profile"
            : profiles.length === 0
              ? "Set up a profile in onboarding to start."
              : ""}
        </span>
      )}
    </div>
  );
}

function ProfileEntry({ profile }: { profile: ProfileSummary }) {
  return (
    <DropdownMenuRadioItem value={profile.id} className="items-start gap-2 py-2">
      <span className="flex min-w-0 flex-col gap-1">
        <span className="flex flex-wrap items-center gap-1.5">
          <span className="min-w-0 font-medium [overflow-wrap:anywhere] whitespace-normal">
            {profile.displayName}
          </span>
          <Badge variant="outline">{ownershipLabel(profile)}</Badge>
        </span>
        {profile.invitation ? (
          <StatusBadge
            kind="householdInvitation"
            status={profile.invitation}
            srPrefix="Invitation status"
          />
        ) : (
          <StatusBadge
            kind="consent"
            status={profile.consentStatus}
            srPrefix="Consent status"
          />
        )}
      </span>
    </DropdownMenuRadioItem>
  );
}
