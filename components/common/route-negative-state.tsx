/**
 * Shared negative states for request routes.
 *
 * When a region, route, translation or sending switch blocks a request, the
 * user gets the same calm explanation everywhere: what the state means for
 * them, and what they can do instead. The copy never implies that a broker
 * holds the person's data and never presents a self-submitted letter as sent.
 *
 * The component deliberately renders no live region role: pages that announce
 * results keep exactly one `role="status"` element of their own.
 */
import type { LucideIcon } from "lucide-react";
import { LanguagesIcon, MapPinOffIcon, MailXIcon, RouteOffIcon } from "lucide-react";
import Link from "next/link";
import type { RequestChannel } from "@prisma/client";

import { goalPath, type RequestGoal } from "@/lib/requests/goals";
import { cn } from "@/lib/utils";

/**
 * What each channel expects from the person submitting. These describe the
 * route, not a delivery: a self-submitted letter is never shown as sent.
 * Shared by the availability check, onboarding and the request composer.
 * Consider moving to lib/requests/labels.ts at integration time.
 */
export const CHANNEL_EXPECTATION: Record<RequestChannel, string> = {
  EMAIL: "Email: you review and approve the exact message before anything is sent.",
  WEB_FORM: "Web form: you fill it in and submit it yourself on the broker site.",
  API: "Published API: you submit the request yourself through the broker interface.",
  POSTAL: "Post: you print, frank and post the letter yourself.",
  DROP: "DROP platform: you submit the request yourself on the state platform.",
};

export type RouteNegativeKind =
  | "unsupported-region"
  | "no-approved-route"
  | "missing-approved-translation"
  | "sending-disabled";

const ROUTE_NEGATIVE_COPY: Record<
  RouteNegativeKind,
  { title: string; explanation: string; icon: LucideIcon }
> = {
  "unsupported-region": {
    title: "This region is not set up here",
    explanation:
      "This instance has no reviewed legal rules for the selected region. Brokermogger never substitutes another region's rules, and this says nothing about who holds your data. A maintainer can add the region as reviewed configuration.",
    icon: MapPinOffIcon,
  },
  "no-approved-route": {
    title: "No reviewed route for this request",
    explanation:
      "No broker on this instance currently combines a verified contact method with an approved letter for this request type and region. This says nothing about who holds your data.",
    icon: RouteOffIcon,
  },
  "missing-approved-translation": {
    title: "No approved translation for this letter",
    explanation:
      "A letter exists for this route, but its translation has not been reviewed and approved for this region yet. A maintainer needs human approval before the letter can be used.",
    icon: LanguagesIcon,
  },
  "sending-disabled": {
    title: "Automatic sending is switched off",
    explanation:
      "This instance has external sending disabled. You can still prepare a letter, download it and submit it yourself. Nothing leaves this instance without your explicit approval.",
    icon: MailXIcon,
  },
};

export interface RouteNegativeStateProps {
  kind: RouteNegativeKind;
  /** Extra context sentence rendered after the standard explanation. */
  detail?: string | undefined;
  /** Heading level so the state fits the surrounding heading order. */
  headingLevel?: 2 | 3 | 4;
  /**
   * When set, renders a practice-mode alternative for this goal. Pages that
   * already offer a practice link should leave this unset to avoid duplicates.
   */
  practiceGoal?: RequestGoal | null | undefined;
  /** Render the broker directory alternative. Defaults to true. */
  showDirectoryLink?: boolean | undefined;
  className?: string | undefined;
}

export function RouteNegativeState({
  kind,
  detail,
  headingLevel = 2,
  practiceGoal,
  showDirectoryLink = true,
  className,
}: RouteNegativeStateProps) {
  const copy = ROUTE_NEGATIVE_COPY[kind];
  const Icon = copy.icon;
  const Heading = `h${headingLevel}` as const;
  return (
    <div
      data-testid="route-negative-state"
      data-kind={kind}
      className={cn(
        "flex min-w-0 flex-col items-start gap-3 rounded-lg border border-dashed border-border bg-card/60 p-4 sm:p-5",
        className
      )}
    >
      <div className="flex items-center gap-2.5">
        <span
          aria-hidden="true"
          className="flex size-8 shrink-0 items-center justify-center rounded-md border border-border bg-muted/60 text-muted-foreground"
        >
          <Icon className="size-4" />
        </span>
        <Heading className="font-heading text-[15px] font-semibold tracking-[-0.01em]">
          {copy.title}
        </Heading>
      </div>
      <p className="max-w-prose text-sm leading-6 text-pretty text-muted-foreground">
        {copy.explanation}
        {detail ? <span className="text-foreground"> {detail}</span> : null}
      </p>
      {showDirectoryLink || practiceGoal ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          {practiceGoal ? (
            <Link
              prefetch={false}
              className="inline-flex min-h-11 items-center font-medium underline underline-offset-4 pointer-fine:md:min-h-9"
              href={goalPath("/onboarding", practiceGoal, "practice")}
            >
              Open practice mode with fictional brokers
            </Link>
          ) : null}
          {showDirectoryLink ? (
            <Link
              prefetch={false}
              className="inline-flex min-h-11 items-center font-medium underline underline-offset-4 pointer-fine:md:min-h-9"
              href="/brokers"
            >
              Browse the broker directory
            </Link>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
