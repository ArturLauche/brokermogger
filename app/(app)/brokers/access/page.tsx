import { ArrowRightIcon, SearchXIcon } from "lucide-react";
import Link from "next/link";
import { resolveActiveProfileForRequest } from "@/app/_lib/active-profile";
import { EmptyState } from "@/components/common/empty-state";
import { ExternalLink } from "@/components/common/external-link";
import { ListInputErrorPage } from "@/components/common/list-input-error";
import { ListNavigation } from "@/components/common/list-navigation";
import { PageHeader } from "@/components/common/page-header";
import { StatusLabel } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { requireActorOrRedirect } from "@/lib/auth";
import { isAppError } from "@/lib/core/errors";
import { listAccessSuggestions } from "@/lib/db/repositories/accessSuggestions";
import { formatIsoDate } from "@/lib/format/datetime";
import { REQUEST_CHANNEL_LABELS } from "@/lib/requests/labels";

const title = "Find out who has my data";
export const metadata = { title };
export const dynamic = "force-dynamic";

const header = (
  <PageHeader
    title={title}
    breadcrumb={
      <Link className="hover:underline" href="/brokers">
        All brokers
      </Link>
    }
    description="These brokers offer a way to ask for access. This search checks only the catalogue on this instance. It creates no drafts, contacts no brokers and cannot see their records."
  />
);

function setup(description: string, href: string, label: string) {
  return (
    <div className="flex flex-col gap-5">
      {header}
      <EmptyState
        icon={SearchXIcon}
        title="Check your profile first"
        description={description}
        action={
          <Button asChild>
            <Link href={href}>{label}</Link>
          </Button>
        }
      />
    </div>
  );
}

function words(value: string) {
  return value.charAt(0) + value.slice(1).toLowerCase().replaceAll("_", " ");
}

type Suggestion = Awaited<ReturnType<typeof listAccessSuggestions>>["items"][number];

function AccessRoute({ item, jurisdiction }: { item: Suggestion; jurisdiction: string }) {
  const query = new URLSearchParams({ access: item.id, route: item.route });
  const company = item.choice.postalRightMatchingDetail === "companyName";
  const categories = item.dataCategories.length
    ? item.dataCategories.map(words).join(", ")
    : company
      ? "Business contact details"
      : "Data category not specified by the catalogue";
  return (
    <li className="grid min-w-0 items-start gap-4 py-5 text-sm @3xl:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] @5xl:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)_auto] @5xl:gap-8">
      <div className="min-w-0 space-y-2">
        <h2 className="text-base leading-snug font-semibold tracking-tight [overflow-wrap:anywhere]">
          {item.legalName}
        </h2>
        <StatusLabel tone="neutral" label="Possible, not confirmed" />
        <div className="space-y-0.5">
          <p className="text-muted-foreground">{words(item.category)}</p>
          <p>{categories}</p>
        </div>
      </div>
      <div className="min-w-0 space-y-2">
        <h3 className="font-medium">{REQUEST_CHANNEL_LABELS[item.channel]}</h3>
        <p className="max-w-prose leading-relaxed text-muted-foreground">
          This broker has a reviewed access route for {jurisdiction} and a published
          letter is available.
          {company
            ? " The broker asks for your name and employer to match records. You choose a separate reply contact."
            : null}
        </p>
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[13px]">
          <ExternalLink href={item.sourceUrl}>Route source</ExternalLink>
          <span>Method reviewed {formatIsoDate(item.methodReviewedAt)}</span>
        </div>
        {item.needsEmployer && (
          <p>
            Add the person’s employer name in the next step so this broker can match the
            record.
          </p>
        )}
        {item.needsReplyContact && (
          <p>
            A reply contact is also needed. You can add a postal address in the next step.
          </p>
        )}
        {item.choice.sourceReviewDue ? (
          <p>Source review due. Check the broker’s instructions before submitting.</p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-3 @3xl:col-start-2 @5xl:col-start-auto">
        <Button asChild variant="outline">
          <Link href={`/requests/new?${query}`} prefetch={false}>
            Choose broker<span className="sr-only"> {item.legalName}</span>
            <ArrowRightIcon aria-hidden="true" />
          </Link>
        </Button>
      </div>
    </li>
  );
}

export default async function AccessSuggestionsPage({
  searchParams,
}: {
  searchParams: Promise<{ cursor?: string }>;
}) {
  const actor = await requireActorOrRedirect();
  const { active } = await resolveActiveProfileForRequest(actor);
  if (!active)
    return setup(
      "Add a profile and confirm where you live so we can check which access routes apply.",
      "/onboarding",
      "Set up your profile"
    );
  const { cursor } = await searchParams;
  let page;
  try {
    page = await listAccessSuggestions(actor, active.id, { cursor });
  } catch (error) {
    if (!isAppError(error)) throw error;
    if (error.code === "VALIDATION_FAILED" && cursor !== undefined)
      return <ListInputErrorPage title={title} path="/brokers/access" />;
    if (error.code === "CONSENT_INVALID" || error.code === "CONSENT_REQUIRED")
      return active.kind === "SELF"
        ? setup(error.message, "/onboarding", "Finish setup")
        : setup(error.message, "/household", "Review household consent");
    if (error.code === "VALIDATION_FAILED")
      return setup(
        error.message,
        `/vault/profiles/${encodeURIComponent(active.id)}/edit`,
        "Review location"
      );
    throw error;
  }
  if ("needsIdentity" in page && page.needsIdentity)
    return setup(
      "Add your full name and contact email so a broker can match your details and reply. Your profile label stays in this workspace.",
      `/vault/profiles/${encodeURIComponent(active.id)}/edit`,
      "Review profile details"
    );
  return (
    <div className="flex min-w-0 flex-col gap-5">
      {header}
      <section aria-label="Access routes" className="min-w-0">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-y py-3 text-sm">
          <p className="font-medium">
            {active.displayName} · {page.jurisdiction}
          </p>
          <p className="text-muted-foreground">Most recently reviewed brokers first</p>
        </div>
        {page.items.length ? (
          <>
            <ul className="divide-y border-b">
              {page.items.map((item) => (
                <AccessRoute key={item.id} item={item} jurisdiction={page.jurisdiction} />
              ))}
            </ul>
            <p className="max-w-prose py-4 text-sm leading-6 text-muted-foreground">
              Check one recipient and the details to include before creating a draft.
              Email needs a separate approval. Submit postal and web requests yourself.
            </p>
          </>
        ) : (
          <EmptyState
            className="my-4"
            icon={SearchXIcon}
            title={
              cursor || page.nextCursor
                ? "No access routes on this page"
                : "No access routes available for this profile"
            }
            description={
              page.nextCursor
                ? "More entries remain in the catalogue. Continue to the next page to check for reviewed access routes."
                : "A broker needs an active, reviewed method for access, a matching rule and a published letter. Some methods also need a saved matching detail or reply contact. A deletion or opt-out route cannot answer an access question. An empty list says nothing about who holds your data."
            }
            action={
              <Button variant="outline" asChild>
                <Link href="/vault">Review saved details</Link>
              </Button>
            }
            secondaryAction={
              <Link className="text-sm underline" href="/brokers?view=review">
                Browse catalogue sources
              </Link>
            }
          />
        )}
        <ListNavigation
          path="/brokers/access"
          cursor={cursor}
          nextCursor={page.nextCursor}
          filters={{}}
          label="Access suggestions"
        />
      </section>
    </div>
  );
}
