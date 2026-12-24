import Link from "next/link";
import type { RequestChannel, RequestType } from "@prisma/client";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { PageHeader } from "@/components/common/page-header";
import {
  CHANNEL_EXPECTATION,
  RouteNegativeState,
} from "@/components/common/route-negative-state";
import { StatusBadge } from "@/components/common/status-badge";
import { ExternalLink } from "@/components/common/external-link";
import { getWorkspaceProfileForRender } from "@/app/_lib/active-profile";
import { requireActorOrRedirect } from "@/lib/auth";
import { requireAccessSuggestion } from "@/lib/db/repositories/accessSuggestions";
import { getOwnedComposerProfile } from "@/lib/db/repositories/profiles";
import {
  availableBrokerChoices,
  brokerEmailEnabled,
  getInitialBrokerContext,
  listBrokersForChoice,
  listEligibleContextsForBroker,
  suggestedRequestType,
  selectBrokerChoiceContext,
} from "@/lib/db/repositories/catalog";
import { goalPath, readGoal, REQUEST_GOALS } from "@/lib/requests/goals";
import { getGenerationBudget } from "@/lib/db/repositories/requestGeneration";
import { hasRequestIdentity } from "@/lib/requests/identity";
import { assertCurrentProfileConsent } from "@/lib/consent/current";
import { isCompanyNameIdentifier } from "@/lib/brokers/requirements";
import { env } from "@/lib/config/env";
import { isAppError } from "@/lib/core/errors";
import { entityIdSchema } from "@/lib/validation/ids";
import { requestTypeSchema } from "@/lib/validation/enums";
import { MAX_BROKERS_PER_WORKFLOW } from "@/lib/requests/fairUse";
import { IDENTIFIER_TYPE_LABELS, REQUEST_TYPE_LABELS } from "@/lib/requests/labels";
import { defaultTemplateLocaleForCountry } from "@/lib/templates/locales";
import { WorkflowForm } from "./workflow-form";
import { readListResult } from "@/app/_lib/list-result";
import { ListInputErrorPage } from "@/components/common/list-input-error";

export const metadata = { title: "New privacy request" };
export const dynamic = "force-dynamic";

export default async function NewRequestPage({
  searchParams,
}: {
  searchParams: Promise<{
    access?: string;
    route?: string;
    brokers?: string;
    search?: string;
    cursor?: string;
    type?: string;
    mode?: string;
  }>;
}) {
  const actor = await requireActorOrRedirect();
  const { active } = await getWorkspaceProfileForRender(actor);
  const params = await searchParams;
  const discovering = params.access !== undefined || params.route !== undefined;
  const header = (
    <PageHeader
      title={discovering ? "Prepare an access request" : "Start a privacy request"}
      description={
        discovering
          ? "Choose the details this broker may use to match your record. You will review the complete letter next."
          : "Choose a request type and a broker. You can review each letter before it leaves this workspace."
      }
    />
  );
  if (!active)
    return (
      <div className="mx-auto flex w-full max-w-[680px] flex-col gap-6">
        {header}
        <Alert>
          <AlertTitle>A profile is required</AlertTitle>
          <AlertDescription>
            <Link
              className="underline"
              href={goalPath("/onboarding", params.type, params.mode)}
            >
              Set up your profile
            </Link>{" "}
            before you can start a request. Or{" "}
            <Link className="underline" href="/availability">
              check routes without sharing personal details
            </Link>
            .
          </AlertDescription>
        </Alert>
      </div>
    );
  const profile = await getOwnedComposerProfile(actor, active.id);
  try {
    assertCurrentProfileConsent(profile);
  } catch (error) {
    if (!isAppError(error)) throw error;
    return (
      <div className="mx-auto flex w-full max-w-[680px] flex-col gap-6">
        {header}
        <Alert>
          <AlertTitle>Complete profile consent</AlertTitle>
          <AlertDescription>
            {error.message}{" "}
            <Link
              className="underline"
              href={
                profile.kind === "SELF"
                  ? goalPath("/onboarding", params.type, params.mode)
                  : "/household"
              }
            >
              {profile.kind === "SELF" ? "Finish setup" : "Review household consent"}
            </Link>
          </AlertDescription>
        </Alert>
      </div>
    );
  }
  if (!hasRequestIdentity(profile))
    return (
      <div className="mx-auto flex w-full max-w-[680px] flex-col gap-6">
        {header}
        <Alert>
          <AlertTitle>Complete your profile details</AlertTitle>
          <AlertDescription>
            Add your full name and contact email so the broker can match your details and
            reply. Your profile label stays in this workspace.{" "}
            <Link
              className="underline"
              href={`/vault/profiles/${encodeURIComponent(profile.id)}/edit`}
            >
              Review profile details
            </Link>
          </AlertDescription>
        </Alert>
      </div>
    );
  if (
    discovering &&
    Object.keys(params).some((key) => key !== "access" && key !== "route")
  )
    return (
      <ListInputErrorPage title="Prepare an access request" path="/brokers/access" />
    );
  let access: Awaited<ReturnType<typeof requireAccessSuggestion>> | null;
  let initialContext: Awaited<ReturnType<typeof getInitialBrokerContext>>;
  try {
    access = discovering
      ? await requireAccessSuggestion(actor, profile.id, {
          brokerId: params.access,
          route: params.route,
        })
      : null;
    initialContext =
      access?.initial ?? (await getInitialBrokerContext(profile, "current"));
  } catch (error) {
    if (!isAppError(error)) throw error;
    if (
      discovering &&
      ["VALIDATION_FAILED", "CONFLICT", "LEGAL_RULE_UNAVAILABLE"].includes(error.code)
    )
      return (
        <div className="flex flex-col gap-5">
          {header}
          <Alert>
            <AlertTitle>Choose a current access route</AlertTitle>
            <AlertDescription>
              This link is incomplete or the route has changed for the active profile. No
              draft was created.{" "}
              <Link href="/brokers/access" className="underline" prefetch={false}>
                Find brokers I can ask
              </Link>
            </AlertDescription>
          </Alert>
        </div>
      );
    if (error.code !== "VALIDATION_FAILED") throw error;
    return (
      <div className="mx-auto flex w-full max-w-[680px] flex-col gap-6">
        {header}
        <Alert>
          <AlertTitle>Review the profile location</AlertTitle>
          <AlertDescription>
            {error.message}{" "}
            <Link
              className="underline"
              href={`/vault/profiles/${encodeURIComponent(profile.id)}/edit`}
            >
              Review profile
            </Link>
          </AlertDescription>
        </Alert>
      </div>
    );
  }
  if (
    (params.brokers !== undefined && typeof params.brokers !== "string") ||
    (params.type !== undefined && typeof params.type !== "string") ||
    (params.mode !== undefined &&
      params.mode !== "recommended" &&
      params.mode !== "practice")
  )
    return <ListInputErrorPage title="Start a privacy request" path="/requests/new" />;
  const { resolved, types } = initialContext;
  // The resolver returns domain states instead of throwing (D1 contract), so
  // an unresolvable location branches on state here rather than via catch.
  if (!resolved.jurisdiction) {
    return (
      <div className="mx-auto flex w-full max-w-[680px] flex-col gap-6">
        {header}
        <Alert>
          <AlertTitle>Review the profile location</AlertTitle>
          <AlertDescription>
            {resolved.state === "unconfirmed-residency"
              ? "Confirm residency before a jurisdiction pack can be selected."
              : "This country is not in the shipped jurisdiction packs. A maintainer can add it as configuration; the product will not invent a legal right."}{" "}
            <Link
              className="underline"
              href={`/vault/profiles/${encodeURIComponent(profile.id)}/edit`}
            >
              Review profile
            </Link>
          </AlertDescription>
        </Alert>
      </div>
    );
  }
  const jurisdiction = resolved.jurisdiction;
  const parsedType = requestTypeSchema.safeParse(params.type);
  const mode = params.mode === "practice" ? "practice" : "recommended";
  const requested = access
    ? [access.item.id]
    : [...new Set(params.brokers?.split(",").filter(Boolean))];
  const validIds = requested
    .filter((id) => entityIdSchema.safeParse(id).success)
    .slice(0, MAX_BROKERS_PER_WORKFLOW);
  const linkedBrokerId =
    !access && params.type === undefined && requested.length === 1
      ? validIds[0]
      : undefined;
  const linkedContexts = linkedBrokerId
    ? await listEligibleContextsForBroker(initialContext, linkedBrokerId, mode)
    : [];
  const inferredContext = linkedContexts.length === 1 ? linkedContexts[0] : undefined;
  const typeOptions = linkedContexts.length > 1 ? linkedContexts : [];
  const explicit = types.find((type) => type === params.type);
  const unavailableType = parsedType.success && !explicit;
  const fresh = !access && params.type === undefined && requested.length === 0;
  async function readDirectory() {
    const suggested = fresh
      ? await suggestedRequestType(initialContext, mode)
      : undefined;
    const intended = explicit ?? suggested;
    const context =
      access?.context ??
      inferredContext ??
      (intended ? await selectBrokerChoiceContext(initialContext, intended) : null);
    const preselected = context && !typeOptions.length ? validIds : [];
    const result = access
      ? {
          ok: true as const,
          value: { items: [], selected: [access.item], nextCursor: null },
        }
      : await readListResult(
          listBrokersForChoice(
            { search: params.search, cursor: params.cursor },
            context,
            mode,
            preselected
          )
        );
    return { suggested, context, result };
  }
  const [{ suggested, context, result }, budget, waysChoice, emailSending] =
    await Promise.all([
      readDirectory(),
      getGenerationBudget(actor),
      access ? null : availableBrokerChoices(initialContext, mode),
      access || mode === "practice" ? null : brokerEmailEnabled(),
    ]);
  if (!result.ok)
    return <ListInputErrorPage title="Start a privacy request" path="/requests/new" />;
  // Early summary of the usable ways, derived read-only from the same
  // catalogue scan the composer uses. One extra bounded scan; the fresh-visit
  // suggestion keeps its own scan inside suggestedRequestType.
  const waysSummary: {
    type: RequestType;
    count: number;
    channels: RequestChannel[];
  }[] = (waysChoice?.choices ?? [])
    .filter((choice) => choice.count > 0)
    .map((choice) => ({
      type: choice.type,
      count: choice.count,
      channels: [...new Set(choice.examples.map((example) => example.channel))],
    }));
  const directory = result.value;
  const brokers = [
    ...new Map(
      [...directory.selected, ...directory.items].map((broker) => [broker.id, broker])
    ).values(),
  ];
  const selectionNotice = [
    fresh && !suggested && types.length
      ? mode === "practice"
        ? "No practice route found in the initial check. Choose a goal to browse more pages, or return to reviewed brokers."
        : "No reviewed route found in the initial check. Choose a goal to browse all matching pages, or try fictional brokers."
      : unavailableType
        ? "The request type in that link is not available for this profile. Choose a request type below, then select brokers again."
        : params.type && !parsedType.success
          ? "The request type in that link was not recognised. Choose a request type below before continuing."
          : null,
    inferredContext && directory.selected.length
      ? `The request type for the linked broker was set to ${REQUEST_TYPE_LABELS[inferredContext.requestType]}.`
      : null,
    !unavailableType &&
    (params.type === undefined || parsedType.success) &&
    !typeOptions.length &&
    requested.length > directory.selected.length
      ? "Some brokers selected earlier are no longer available for this profile, request type or mode, or you reached the selection limit. Please check the list below."
      : null,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <div className="flex min-w-0 flex-col gap-5">
      {header}
      <section
        className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1 border-y py-2.5"
        aria-labelledby="profile-heading"
      >
        <h2 id="profile-heading" className="text-sm font-semibold">
          {profile.displayName}
        </h2>
        <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          {jurisdiction.name}{" "}
          <StatusBadge kind="consent" status={profile.consentStatus} />
        </p>
        <details className="text-sm open:grow @lg:ml-auto">
          <summary className="cursor-pointer py-1 font-medium">
            Applicable rules and limits
          </summary>
          <div className="max-w-prose space-y-4 py-3 leading-6">
            <p className="text-muted-foreground">
              The reply deadline counts from when the request was submitted or received.
              When you review the draft, you will see the rule and source used for your
              request type.
            </p>
            {resolved.rules.map((rule) => (
              <div key={rule.legalRuleVersionId} className="space-y-1">
                <p className="font-medium">{rule.lawName}</p>
                <p>{rule.legalBasisText}</p>
                <p className="text-muted-foreground">
                  Confidence: {rule.confidence.toLowerCase()}
                  {rule.requiresLegalReview ? " · Requires legal review" : ""}
                </p>
                <ExternalLink href={rule.sourceUrl}>{rule.sourceTitle}</ExternalLink>
              </div>
            ))}
            {resolved.scheduledRules.map((rule) => (
              <div key={rule.legalRuleVersionId} className="space-y-1">
                <p className="font-medium">{rule.lawName} (scheduled)</p>
                <p>{rule.legalBasisText}</p>
                <p className="text-muted-foreground">
                  Not yet in effect
                  {rule.status === "PUBLISHED"
                    ? ` · effective ${rule.effectiveFrom.toISOString().slice(0, 10)}`
                    : " · awaits operator publication"}
                  . It is not a basis for a request today.
                </p>
                <ExternalLink href={rule.sourceUrl}>{rule.sourceTitle}</ExternalLink>
              </div>
            ))}
            {resolved.notes.map((note) => (
              <p key={note} className="text-muted-foreground">
                {note}
              </p>
            ))}
          </div>
        </details>
      </section>
      {linkedBrokerId && typeOptions.length ? (
        <Alert role="region" aria-labelledby="linked-broker-types">
          <AlertTitle id="linked-broker-types">
            Choose a request type for the linked broker
          </AlertTitle>
          <AlertDescription>
            This broker has multiple compatible request types.
            <ul className="flex flex-wrap gap-x-4 gap-y-2">
              {typeOptions.map(({ requestType }) => {
                const query = new URLSearchParams({
                  brokers: linkedBrokerId,
                  type: requestType,
                });
                if (mode === "practice") query.set("mode", mode);
                return (
                  <li key={requestType}>
                    <Link className="underline" href={`/requests/new?${query}`}>
                      {REQUEST_TYPE_LABELS[requestType]}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </AlertDescription>
        </Alert>
      ) : null}
      {!access && waysSummary.length > 0 ? (
        <section
          aria-labelledby="ways-heading"
          className="min-w-0 space-y-3 rounded-lg border bg-card p-4 sm:p-5"
        >
          <h2
            id="ways-heading"
            className="font-heading text-base font-semibold tracking-[-0.01em]"
          >
            Ways you can use
          </h2>
          <p className="max-w-prose text-sm leading-6 text-muted-foreground">
            These reviewed ways match your profile location
            {mode === "practice" ? " in practice mode" : ""}. Preparing a draft sends
            nothing: you approve each email separately, and you submit manual routes
            yourself. A downloaded letter is never marked as sent.
          </p>
          <ul className="min-w-0 divide-y border-y text-sm">
            {waysSummary.map((way) => {
              const wayGoal = readGoal(way.type);
              return (
                <li key={way.type} className="min-w-0 py-2.5">
                  <p className="font-medium">
                    {wayGoal ? (
                      REQUEST_GOALS[wayGoal]
                    ) : (
                      <span className="capitalize">{REQUEST_TYPE_LABELS[way.type]}</span>
                    )}
                  </p>
                  <p className="text-muted-foreground">
                    {way.count} reviewed {way.count === 1 ? "route" : "routes"}
                    {way.channels.length
                      ? ` · ${way.channels
                          .map((channel) => CHANNEL_EXPECTATION[channel])
                          .join(" ")}`
                      : ""}
                  </p>
                </li>
              );
            })}
          </ul>
          {emailSending === false ? (
            <RouteNegativeState
              kind="sending-disabled"
              headingLevel={3}
              showDirectoryLink={false}
            />
          ) : null}
        </section>
      ) : null}
      {!access && waysSummary.length === 0 && types.length > 0 ? (
        // When no reviewed way exists, the composer explains the gap and, when
        // automatic sending is off, says so next to it. The ways section above
        // renders the same sending notice when ways exist. The form renders its
        // own inline state only when no request type exists at all, so at most
        // one no-approved-route state is visible per page.
        <>
          <RouteNegativeState kind="no-approved-route" />
          {emailSending === false ? (
            <RouteNegativeState
              kind="sending-disabled"
              headingLevel={3}
              showDirectoryLink={false}
            />
          ) : null}
        </>
      ) : null}
      <WorkflowForm
        key={`${profile.id}:${jurisdiction.id}:${access?.item.route ?? ""}`}
        access={
          access
            ? {
                brokerId: access.item.id,
                route: access.item.route,
                channel: access.item.channel,
                destination: access.item.destination,
              }
            : null
        }
        mode={mode}
        budget={budget}
        directory={{
          nextCursor: directory.nextCursor,
          cursor: params.cursor ?? "",
          search: params.search ?? "",
          selectionNotice,
          hasMatches: directory.items.length > 0,
          // Only navigation can change intent. Eligibility, inferred defaults
          // and result order can all change during a refresh of this same link.
          intent: JSON.stringify({
            mode,
            type: params.type,
            brokers: [...validIds].sort(),
          }),
        }}
        initial={{
          profileId: profile.id,
          requestType: context?.requestType ?? "",
          replyContactId: "",
          documentLocale: defaultTemplateLocaleForCountry(profile.countryCode),
          brokerIds: directory.selected.map((broker) => broker.id).join(","),
          identifierIds: profile.identifiers
            .filter((row) => row.isPrimary)
            .map((row) => row.id)
            .join(","),
        }}
        types={types}
        privateReceivingAvailable={Boolean(env.RESEND_RECEIVING_DOMAIN)}
        identifiers={profile.identifiers.map((row) => ({
          id: row.id,
          type: row.type,
          isEmployer: isCompanyNameIdentifier(row),
          workspaceLabel: row.label,
          maskedPreview: row.maskedPreview,
          label: `${isCompanyNameIdentifier(row) ? "Employer name" : IDENTIFIER_TYPE_LABELS[row.type]} — ${row.maskedPreview}`,
        }))}
        brokers={brokers.map((broker) => ({
          id: broker.id,
          revision: "revision" in broker ? broker.revision : broker.route,
          label: `${broker.legalName}${broker.isDemoData ? " (demo)" : ""}`,
          ...broker.choice,
        }))}
      />
    </div>
  );
}
