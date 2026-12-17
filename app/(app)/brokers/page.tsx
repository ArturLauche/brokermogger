import { ArrowRightIcon, Building2Icon } from "lucide-react";
import Link from "next/link";

import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { StatusBadge } from "@/components/common/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { resolveActiveProfileForRequest } from "@/app/_lib/active-profile";
import { requireActorOrRedirect } from "@/lib/auth";
import {
  getInitialBrokerContext,
  listBrokersForChoice,
  listBrokersForDirectory,
  suggestedRequestType,
  selectBrokerChoiceContext,
} from "@/lib/db/repositories/catalog";
import { isAppError } from "@/lib/core/errors";
import {
  BROKER_CHOICE_LABELS,
  MORE_BROKER_CHOICES,
  NO_RECOMMENDED_BROKERS,
  REQUEST_TYPE_LABELS,
} from "@/lib/requests/labels";
import { ListNavigation } from "@/components/common/list-navigation";
import { ListFilters } from "@/components/common/list-filters";
import { ListResultSummary } from "@/components/common/list-result-summary";
import { brokerCategorySchema } from "@/lib/validation/enums";
import { readListResult } from "@/app/_lib/list-result";
import { ListInputErrorPage } from "@/components/common/list-input-error";

export const metadata = { title: "Brokers" };
export const dynamic = "force-dynamic";

export default async function BrokersPage({
  searchParams,
}: {
  searchParams: Promise<{
    search?: string;
    category?: string;
    cursor?: string;
    type?: string;
    view?: string;
  }>;
}) {
  const actor = await requireActorOrRedirect();
  const { active } = await resolveActiveProfileForRequest(actor);
  const params = await searchParams;
  if (params.type !== undefined && typeof params.type !== "string")
    return <ListInputErrorPage title="Brokers" path="/brokers" />;
  const reviewing = params.view === "review";
  let initialContext = null;
  let emptyReason = "Confirm the active profile’s residence to see recommendations.";
  if (!reviewing && active) {
    try {
      initialContext = await getInitialBrokerContext(active, "current");
    } catch (error) {
      if (!isAppError(error) || error.code !== "VALIDATION_FAILED") throw error;
      emptyReason = error.message;
    }
  }
  const intended =
    initialContext && params.type === undefined
      ? await suggestedRequestType(initialContext)
      : initialContext?.types.find((type) => type === params.type);
  const context =
    initialContext && intended
      ? await selectBrokerChoiceContext(initialContext, intended)
      : null;
  const result = await readListResult(
    (async () => {
      if (reviewing) {
        const page = await listBrokersForDirectory(params);
        return {
          ...page,
          items: page.items.map((broker) => ({ ...broker, choice: null })),
        };
      }
      const page = await listBrokersForChoice(params, context, "recommended");
      return { ...page, total: null };
    })()
  );
  if (!result.ok) return <ListInputErrorPage title="Brokers" path="/brokers" />;
  const page = result.value;
  const filters = {
    search: params.search,
    category: params.category,
    type: context?.requestType ?? params.type,
    view: reviewing ? "review" : undefined,
  };
  const viewQuery = new URLSearchParams();
  for (const [key, value] of Object.entries(filters))
    if (value && key !== "view") viewQuery.set(key, value);
  if (!reviewing) viewQuery.set("view", "review");
  const workflowPath = context
    ? `/requests/new?type=${context.requestType}`
    : "/requests/new";

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Brokers"
        description={
          reviewing
            ? "Browse recorded sources, including fictional examples and entries awaiting operator review."
            : initialContext
              ? `Recommendations for ${active?.displayName} in ${initialContext.resolved.jurisdiction.name}.`
              : "Find broker methods for the active profile’s confirmed residence."
        }
        actions={
          <>
            {active ? (
              <Button asChild variant="outline">
                <Link href="/brokers/access" prefetch={false}>
                  Find brokers I can ask
                </Link>
              </Button>
            ) : null}
            <Button asChild>
              <Link href={workflowPath}>Start a new request</Link>
            </Button>
          </>
        }
      />
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
        <div className="max-w-prose space-y-1">
          <h2 className="font-semibold">
            {reviewing ? "Catalogue review" : "Prepare a request"}
          </h2>
          <p className="text-muted-foreground">
            {reviewing
              ? "Inspect recorded sources and instructions. Fictional entries are labelled Demo."
              : "These methods match the selected request and location. Review each message before approval. An available method does not guarantee delivery."}
          </p>
        </div>
        <Link
          className="inline-flex min-h-9 w-fit items-center gap-1.5 underline"
          href={`/brokers?${viewQuery}`}
        >
          {reviewing ? "See recommendations" : "Browse all entries for review"}
          <ArrowRightIcon aria-hidden="true" className="size-3.5" />
        </Link>
      </div>
      <ListFilters
        path="/brokers"
        prefix="broker-directory"
        searchLabel="Broker name"
        values={filters}
        hidden={{ view: filters.view, type: reviewing ? filters.type : undefined }}
        resetHref={reviewing ? "/brokers?view=review" : "/brokers"}
        selects={[
          ...(initialContext?.types.length
            ? [
                {
                  name: "type",
                  label: "Request type",
                  options: initialContext.types.map((type) => ({
                    value: type,
                    label: REQUEST_TYPE_LABELS[type],
                  })),
                },
              ]
            : []),
          {
            name: "category",
            label: "Category",
            options: [
              { value: "all", label: "All categories" },
              ...brokerCategorySchema.options.map((value) => ({
                value,
                label: value.toLowerCase().replaceAll("_", " "),
              })),
            ],
          },
        ]}
      />
      {page.total === null ? null : (
        <ListResultSummary shown={page.items.length} total={page.total} noun="broker" />
      )}
      {page.items.length === 0 ? (
        <EmptyState
          icon={Building2Icon}
          title={
            reviewing
              ? "No brokers match"
              : page.nextCursor
                ? "No recommendations on this page"
                : "No recommended brokers"
          }
          description={
            reviewing
              ? "Try changing the search or category."
              : !initialContext
                ? emptyReason
                : !context
                  ? initialContext.types.length
                    ? "No matching reviewed route is available. Choose a request type to check it, or browse the full directory."
                    : "No initial request type has a published rule and template for this location."
                  : page.nextCursor
                    ? MORE_BROKER_CHOICES
                    : NO_RECOMMENDED_BROKERS
          }
        />
      ) : (
        <Table scrollLabel="Broker directory" reflow>
          <TableHeader>
            <TableRow>
              <TableHead>Broker and category</TableHead>
              <TableHead>Verification</TableHead>
              <TableHead>Submission method</TableHead>
              {!reviewing ? <TableHead>Next step</TableHead> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {page.items.map((broker) => (
              <TableRow key={broker.id}>
                <TableCell>
                  <div className="flex flex-col items-start gap-0.5">
                    <Link
                      className="font-medium text-foreground underline decoration-muted-foreground/50 underline-offset-4 hover:decoration-current"
                      href={`/brokers/${broker.id}`}
                    >
                      {broker.legalName}
                    </Link>
                    <p className="text-[13px] text-muted-foreground">
                      {broker.category.replaceAll("_", " ").toLowerCase()}
                    </p>
                  </div>
                </TableCell>
                <TableCell>
                  <StatusBadge
                    kind="brokerVerification"
                    status={broker.verificationStatus}
                  />
                </TableCell>
                <TableCell>
                  <div className="flex flex-col items-start gap-1.5">
                    <p className="text-[13px] font-medium text-foreground">
                      {broker.choice
                        ? BROKER_CHOICE_LABELS[broker.choice.route]
                        : broker.readiness.label}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {broker.isDemoData ? <Badge variant="outline">Demo</Badge> : null}
                      {broker.productionSendingEnabled ? (
                        <Badge>Email sending on for this broker</Badge>
                      ) : (
                        <Badge variant="secondary">
                          Email sending off for this broker
                        </Badge>
                      )}
                    </div>
                    {(broker.choice?.sourceReviewDue ??
                    broker.readiness.warnings.length > 0) ? (
                      <p className="text-xs font-medium text-warning">
                        Source needs a fresh check
                      </p>
                    ) : null}
                  </div>
                </TableCell>
                {!reviewing ? (
                  <TableCell>
                    {" "}
                    {broker.choice && context ? (
                      <Button variant="outline" size="sm" asChild>
                        <Link
                          href={`${workflowPath}&brokers=${encodeURIComponent(broker.id)}`}
                        >
                          Prepare a request
                          <span className="sr-only"> for {broker.legalName}</span>
                          <ArrowRightIcon aria-hidden="true" className="size-3.5" />
                        </Link>
                      </Button>
                    ) : null}
                  </TableCell>
                ) : null}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <ListNavigation
        path="/brokers"
        filters={filters}
        cursor={params.cursor}
        nextCursor={page.nextCursor}
        label="Broker results"
      />
    </div>
  );
}
