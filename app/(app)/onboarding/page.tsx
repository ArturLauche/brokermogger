import Link from "next/link";
import { PageHeader } from "@/components/common/page-header";
import { Button } from "@/components/ui/button";
import { requireActorOrRedirect, getSessionUser } from "@/lib/auth";
import { getResumableOnboarding } from "@/lib/db/repositories/onboarding";
import { maskEmail } from "@/lib/security/masking";
import { readGoal, REQUEST_GOALS, goalPath } from "@/lib/requests/goals";
import { ProfileSetup } from "./profile-form";

export const metadata = { title: "Set up your profile" };
export const dynamic = "force-dynamic";

export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; mode?: string }>;
}) {
  const params = await searchParams;
  const goal = readGoal(params.type);
  const practice = params.mode === "practice";
  const actor = await requireActorOrRedirect();
  const profile = await getResumableOnboarding(actor);
  const user = profile?.onboardingCompletedAt ? null : await getSessionUser();
  const maskedSignInEmail = user ? maskEmail(user.email) : undefined;
  return (
    <div className="@container mx-auto flex w-full max-w-6xl flex-col gap-5">
      <PageHeader
        title={
          profile?.onboardingCompletedAt
            ? "Your profile is ready"
            : profile
              ? "Continue profile setup"
              : "Set up your profile"
        }
        description={
          profile?.onboardingCompletedAt
            ? `${profile.displayName} · Review your details before preparing a request.`
            : "Provide only the details needed to match your broker records. No date of birth, government ID, biometrics or children’s data."
        }
      />
      <p className="text-sm leading-6 text-muted-foreground">
        {goal ? (
          <>
            <strong className="text-foreground">
              {practice ? "Practice only · " : ""}
              {REQUEST_GOALS[goal]}
            </strong>
            . We’ll check availability again for your confirmed residence. No broker is
            selected.{" "}
          </>
        ) : (
          "Not sure what’s available? "
        )}
        <Link href="/availability" className="underline underline-offset-4">
          Check routes without a profile
        </Link>
      </p>
      {profile?.onboardingCompletedAt ? (
        <section
          className="grid gap-5 border-y py-5 @2xl:grid-cols-2"
          aria-label="Profile next steps"
        >
          <div className="space-y-3">
            <h2 className="text-base font-semibold">Choose a broker</h2>
            <p className="max-w-prose text-sm leading-6 text-muted-foreground">
              Review the recipient and exact text of each draft. Nothing is sent just by
              preparing a request.
            </p>
            <Button asChild>
              <Link href={goalPath("/requests/new", goal, params.mode)}>
                Prepare a request
              </Link>
            </Button>
          </div>
          <div className="space-y-3">
            <h2 className="text-base font-semibold">Check matching details</h2>
            <p className="max-w-prose text-sm leading-6 text-muted-foreground">
              Your profile contact address can appear in a letter. You can edit names,
              addresses and other identifiers in the vault.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline">
                <Link href={`/vault/profiles/${profile.id}/edit`}>Edit profile</Link>
              </Button>
              <Button asChild variant="ghost">
                <Link href="/vault">Data vault</Link>
              </Button>
            </div>
          </div>
        </section>
      ) : (
        <ProfileSetup
          goal={goal}
          practice={practice}
          profileId={profile?.id ?? null}
          maskedSignInEmail={maskedSignInEmail}
        />
      )}
    </div>
  );
}
