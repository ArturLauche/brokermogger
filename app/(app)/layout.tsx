/**
 * Authenticated workspace layout.
 *
 * Real authorization happens in each page and server action. The redirect here
 * is only so that a signed-out visitor does not see an empty shell.
 */
import { cookies } from "next/headers";
import type { ReactNode } from "react";

import { AppShell } from "@/components/layout/app-shell";
import { operatorNavigation } from "@/app/_lib/operator-navigation";
import { APP_NAV_ITEMS } from "@/components/layout/navigation";
import { requireActorOrRedirect, getSessionUser } from "@/lib/auth";
import { listProfilesForActor } from "@/lib/db/repositories/profiles";
import { listHousehold } from "@/lib/household/service";
import { pickActiveProfile } from "@/lib/profiles/resolveActive";
import { ACTIVE_PROFILE_COOKIE } from "@/lib/profiles/active";
import { maskEmail } from "@/lib/security/masking";

import { setActiveProfile } from "./actions";

export const dynamic = "force-dynamic";

export const metadata = {
  robots: { index: false, follow: false },
};

export default async function AppLayout({ children }: { children: ReactNode }) {
  const actor = await requireActorOrRedirect();
  const [user, profiles, jar] = await Promise.all([
    getSessionUser(),
    listProfilesForActor(actor),
    cookies(),
  ]);
  if (!user) {
    return null;
  }

  const cookieId = jar.get(ACTIVE_PROFILE_COOKIE)?.value;
  const active = pickActiveProfile(profiles, cookieId)?.id ?? null;
  const members = profiles.some((profile) => profile.kind === "HOUSEHOLD_ADULT")
    ? await listHousehold(actor)
    : [];
  const invitations = new Map(
    members.map((member) => [member.profileId, member.invitationState.kind])
  );
  const maskedEmail = maskEmail(user.email);

  return (
    <AppShell
      user={{
        displayName: user.name && user.name !== user.email ? user.name : maskedEmail,
        maskedEmail,
        role: user.role,
      }}
      profiles={profiles.map((profile) => ({
        id: profile.id,
        displayName: profile.displayName,
        kind: profile.kind,
        consentStatus: profile.consentStatus,
        ...(profile.kind === "HOUSEHOLD_ADULT"
          ? { invitation: invitations.get(profile.id) ?? "NEW_INVITATION_REQUIRED" }
          : {}),
      }))}
      activeProfileId={active}
      navItems={[...APP_NAV_ITEMS, ...operatorNavigation(actor)]}
      onProfileChange={setActiveProfile}
    >
      {children}
    </AppShell>
  );
}
