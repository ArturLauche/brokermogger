import Link from "next/link";
import { ArrowLeftIcon, ChevronDownIcon, MailIcon } from "lucide-react";
import { requireAdminPage } from "@/app/_lib/admin-page";
import { ExternalLink } from "@/components/common/external-link";
import { PageHeader } from "@/components/common/page-header";
import { StatusLabel } from "@/components/common/status-badge";
import { GermanyPackInstallForm } from "@/components/admin/germany-pack-install-form";
import {
  GERMANY_CATALOGUE_PACK_IDS,
  isGermanyCataloguePackId,
} from "@/lib/catalogue/packs/germanyResult";
import { listGermanyReadiness } from "@/lib/db/repositories/germanyReadiness";
import { formatIsoDate } from "@/lib/format/datetime";
import { REQUEST_TYPE_LABELS } from "@/lib/requests/labels";

import { germanyCataloguePackAction } from "./actions";

export const metadata = { title: "Germany postal routes" };

export default async function GermanyRoutesPage() {
  const actor = await requireAdminPage("admin:broker:read");
  const routes = await listGermanyReadiness(actor);
  const available = routes.filter(({ status }) => status === "Available").length;
  return (
    <>
      <PageHeader
        breadcrumb={
          <Link
            className="inline-flex items-center gap-1.5 hover:underline"
            href="/admin/brokers"
          >
            <ArrowLeftIcon aria-hidden="true" className="size-3.5" />
            Broker administration
          </Link>
        }
        title="Germany postal routes"
        description="Check which letters a person with confirmed German residence can prepare. Each letter needs approval and personal posting. Email sending is separate."
      />
      <section aria-labelledby="availability" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="availability" className="font-semibold tabular-nums">
            {available} of {routes.length} routes available
          </h2>
          <p className="text-sm text-muted-foreground">
            Public instructions reviewed. Delivery, matching and outcomes remain
            unobserved.
          </p>
        </div>
        {!available ? (
          <p role="status" className="max-w-prose text-sm">
            No reviewed postal route is available here yet. Check the publication, source
            and local activation for each entry below.
          </p>
        ) : null}
        <ul className="divide-y rounded-lg border bg-card">
          {routes.map((route) => (
            <RouteRow route={route} key={route.slug} />
          ))}
        </ul>
      </section>
      <section className="space-y-4" aria-labelledby="import">
        <div className="space-y-2">
          <h2 id="import" className="font-semibold">
            Preview Germany catalogue packs
          </h2>
          <p className="max-w-prose text-sm leading-6 text-muted-foreground">
            Run a read-only preview on this instance, review each change, then apply that
            exact preview. The import covers brokers and templates. Route and coverage
            records require a separate backfill. Newly imported brokers stay inactive
            until a maintainer offers the route.
          </p>
        </div>
        {GERMANY_CATALOGUE_PACK_IDS.map((pack) => (
          <GermanyPackInstallForm
            key={pack}
            pack={pack}
            action={germanyCataloguePackAction}
          />
        ))}
        <details className="text-sm">
          <summary className="min-h-9 w-fit cursor-pointer font-medium">
            Command-line equivalents
          </summary>
          <div className="mt-2 space-y-2">
            {GERMANY_CATALOGUE_PACK_IDS.map((pack) => (
              <code
                key={pack}
                className="block w-fit max-w-full rounded-md border bg-muted px-3 py-2 text-xs break-words"
              >
                npm run db:upgrade-catalogue -- --pack {pack}
              </code>
            ))}
          </div>
        </details>
        {routes.some(
          (row) => row.status === "Not installed" && !isGermanyCataloguePackId(row.pack)
        ) ? (
          <p role="status" className="text-sm text-warning">
            A released definition has no guided installer. Keep it unsupported and review
            its source and manual route separately.
          </p>
        ) : null}
      </section>
      <section
        className="grid gap-3 border-t pt-5 text-sm leading-6 md:grid-cols-[minmax(10rem,1fr)_3fr]"
        aria-labelledby="limits"
      >
        <h2 id="limits" className="font-semibold">
          Why review is required
        </h2>
        <div className="max-w-prose space-y-3">
          <p>
            The{" "}
            <ExternalLink href="https://www.edpb.europa.eu/sme/be-compliant/respect-individuals-rights_en">
              shared GDPR guidance
            </ExternalLink>{" "}
            measures the response period from receipt. A posting date alone gives an
            estimate. Extensions and exceptions depend on the case.
          </p>
          <p>
            In Germany,{" "}
            <ExternalLink href="https://www.gesetze-im-internet.de/bdsg_2018/__40.html">
              BDSG §40
            </ExternalLink>{" "}
            generally assigns private organisations to state authorities. Check the{" "}
            <ExternalLink href="https://www.datenschutzkonferenz-online.de/datenschutzaufsichtsbehoerden.html">
              official authority directory
            </ExternalLink>{" "}
            for the controller and processing before escalating. Sector-specific and
            cross-border cases need individual review.
          </p>
        </div>
      </section>
    </>
  );
}

function RouteRow({
  route,
}: {
  route: Awaited<ReturnType<typeof listGermanyReadiness>>[number];
}) {
  const { broker, rule, template, status } = route;
  return (
    <li
      id={route.slug}
      className="scroll-mt-32 space-y-3 p-4 text-sm leading-5 [overflow-wrap:anywhere] md:p-5"
    >
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_minmax(0,1fr)] lg:gap-6">
        <div className="space-y-1.5">
          <h3 className="font-semibold">
            {broker?.id ? (
              <Link
                className="underline decoration-muted-foreground/60 underline-offset-4"
                href={`/admin/brokers/${broker.id}`}
              >
                {broker.name}
              </Link>
            ) : (
              route.name
            )}
          </h3>
          <p className="flex items-center gap-1.5 text-muted-foreground">
            <MailIcon className="size-3.5" aria-hidden="true" />
            <span className="capitalize">{REQUEST_TYPE_LABELS[route.requestType]}</span> ·
            Postal
          </p>
          <p className="text-xs text-muted-foreground">
            {broker
              ? broker.active
                ? "Installed · Active"
                : "Installed · Inactive"
              : "Released definition only"}
          </p>
        </div>
        <div className="space-y-1.5">
          <StatusLabel
            label={status}
            tone={
              status === "Available"
                ? "success"
                : status === "Blocked" || status === "Check record"
                  ? "warning"
                  : "neutral"
            }
          />
          <p className="text-muted-foreground">{route.reason}</p>
          {broker?.changedAddress ? (
            <p className="font-medium text-warning">
              The local address differs from the reviewed address. Check the current
              source.
            </p>
          ) : null}
        </div>
        <div className="space-y-1.5">
          {template ? (
            <Link
              href={`/admin/templates/${template.id}/versions/${template.versionId}?germanyPostal=${encodeURIComponent(route.slug)}#preview`}
              className="block w-fit underline underline-offset-4"
            >
              Inspect letter v{template.version}
            </Link>
          ) : (
            <p>No effective letter</p>
          )}
          {template ? (
            <p className="font-mono text-xs text-muted-foreground">{template.key}</p>
          ) : null}
          {rule ? (
            <Link
              className="block w-fit text-xs underline underline-offset-4"
              href={`/admin/legal-rules/${rule.id}/versions/${rule.versionId}`}
            >
              Rule v{rule.version}
              {rule.requiresLegalReview ? " · Legal review required" : ""}
            </Link>
          ) : (
            <p className="text-muted-foreground">No applicable rule</p>
          )}
        </div>
      </div>
      <details className="group">
        <summary className="flex min-h-9 w-fit cursor-pointer list-none items-center gap-1.5 font-medium [&::-webkit-details-marker]:hidden">
          <ChevronDownIcon className="size-4 group-open:rotate-180" aria-hidden="true" />
          Matching details, reply and sources
          <span className="sr-only"> for {route.name}</span>
        </summary>
        <dl className="mt-2 grid gap-x-6 gap-y-2 rounded-md bg-muted/60 p-4 sm:grid-cols-[10rem_1fr] [&_dd]:max-w-prose [&_dt]:text-muted-foreground">
          <dt>Match the record</dt>
          <dd>{route.matching}</dd>
          <dt>Reply instructions</dt>
          <dd>{route.reply}</dd>
          <dt>Reviewed scope</dt>
          <dd>{route.instructions}</dd>
          <dt>Public source</dt>
          <dd>
            <ExternalLink href={route.sourceUrl}>{route.sourceTitle}</ExternalLink> ·
            Reviewed {formatIsoDate(route.reviewedAt)}
          </dd>
          <dt>Local verification</dt>
          <dd>
            {broker?.verifiedAt
              ? formatIsoDate(broker.verifiedAt)
              : "No local date recorded"}
          </dd>
          {rule ? (
            <>
              <dt>Rule source</dt>
              <dd>
                <ExternalLink href={rule.sourceUrl}>{rule.sourceTitle}</ExternalLink> ·
                Reviewed {formatIsoDate(rule.lastReviewedAt)} ·{" "}
                {rule.confidence.toLowerCase()} confidence
              </dd>
            </>
          ) : null}
        </dl>
      </details>
    </li>
  );
}
