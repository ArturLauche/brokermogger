import { LockIcon } from "lucide-react";
import Link from "next/link";

import { ConfirmSubmitButton } from "@/components/common/confirm-submit-button";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { StatusBadge } from "@/components/common/status-badge";
import { Timeline } from "@/components/common/timeline";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { resolveActiveProfileForRequest } from "@/app/_lib/active-profile";
import { requireActorOrRedirect } from "@/lib/auth";
import { getOwnedProfile } from "@/lib/db/repositories/profiles";
import { listConsentRecordsForProfile } from "@/lib/db/repositories/household";
import { getDateFormatter } from "@/app/_lib/datetime";
import { IDENTIFIER_TYPE_LABELS } from "@/lib/requests/labels";

import {
  deleteAccountFromVaultAction,
  deleteIdentifierAction,
  deleteProfileAction,
} from "./actions";
import { IdentifierForm } from "./identifier-form";
import { VaultMaskedIdentifier } from "./masked-identifier";

export const metadata = { title: "Data vault" };
export const dynamic = "force-dynamic";

export default async function VaultPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string }>;
}) {
  const { saved } = await searchParams;
  const actor = await requireActorOrRedirect();
  const { formatStamp } = await getDateFormatter();
  const { active } = await resolveActiveProfileForRequest(actor);

  if (!active) {
    return (
      <>
        <PageHeader
          title="Data vault"
          description="Your stored profiles and matching details."
        />
        <EmptyState
          icon={LockIcon}
          title="No identifiers stored"
          description="Set up your profile first. Identifiers live on a profile."
          action={
            <Button asChild>
              <Link href="/onboarding">Set up your profile</Link>
            </Button>
          }
        />
      </>
    );
  }

  const profile = await getOwnedProfile(actor, active.id);
  const consents = await listConsentRecordsForProfile(actor, profile.id);
  const addresses = profile.identifiers.filter(
    (item) => item.type === "POSTAL_ADDRESS" || item.type === "PREVIOUS_ADDRESS"
  );
  const other = profile.identifiers.filter(
    (item) => item.type !== "POSTAL_ADDRESS" && item.type !== "PREVIOUS_ADDRESS"
  );

  return (
    <div className="@container flex min-w-0 flex-col gap-4">
      <PageHeader
        actions={
          <>
            <StatusBadge kind="consent" status={profile.consentStatus} />
            <Button asChild variant="outline">
              <Link href={`/vault/profiles/${profile.id}/edit`}>Edit profile</Link>
            </Button>
          </>
        }
        title="Data vault"
        description={`Stored identifiers for ${profile.displayName}. Values stay masked until you choose Show.`}
      />
      {saved && ["profile", "address", "identifier", "removed"].includes(saved) && (
        <p
          role="status"
          className="rounded-md border border-success/30 bg-success/8 px-3.5 py-2.5 text-sm text-foreground"
        >
          {saved === "removed"
            ? "Identifier removed. Related requests and derived copies are no longer available."
            : "Changes saved. Regenerate any affected request drafts before approving them."}
        </p>
      )}
      <Tabs
        key={`${profile.id}:${saved ?? ""}`}
        defaultValue={saved === "address" ? "addresses" : "identifiers"}
      >
        <TabsList
          aria-label="Data vault"
          className="grid w-full grid-cols-2 gap-1 sm:inline-flex sm:w-fit [&_[role=tab]]:px-2.5 [&_[role=tab]]:whitespace-normal sm:[&_[role=tab]]:flex-none"
        >
          <TabsTrigger value="identifiers">Identifiers</TabsTrigger>
          <TabsTrigger value="addresses">Addresses</TabsTrigger>
          <TabsTrigger value="household">Household</TabsTrigger>
          <TabsTrigger value="consent">Consent</TabsTrigger>
          <TabsTrigger value="export" className="col-span-2">
            Export and deletion
          </TabsTrigger>
        </TabsList>
        {(["identifiers", "addresses"] as const).map((view) => {
          const address = view === "addresses";
          const rows = address ? addresses : other;
          return (
            <TabsContent
              key={view}
              value={view}
              className="grid min-w-0 items-start gap-5 @4xl:grid-cols-[minmax(0,1.8fr)_minmax(17rem,1fr)] @5xl:gap-8"
            >
              <section className="@container min-w-0 space-y-3">
                <h2 className="text-base font-semibold">
                  {address ? "Saved addresses" : "Matching details"}
                </h2>
                {rows.length ? (
                  <>
                    <p className="text-sm leading-5 text-muted-foreground">
                      {address
                        ? "Review the address a broker can use for matching before you select it for a letter."
                        : "Each request shows which values will be shared. Revealing a value is recorded in the audit log."}
                      <span className="mt-1 block @2xl:hidden">
                        Scroll the table sideways to edit or delete a value.
                      </span>
                    </p>
                    <IdentifierTable rows={rows} />
                  </>
                ) : (
                  <EmptyState
                    icon={LockIcon}
                    title={address ? "No addresses stored" : "No identifiers stored"}
                    description={
                      address
                        ? "Only add an address if you need it for a request."
                        : "Add a matching detail when a broker needs it."
                    }
                  />
                )}
              </section>
              <div className="min-w-0 border-t pt-5 @4xl:border-t-0 @4xl:border-l @4xl:pt-0 @4xl:pl-6">
                <IdentifierForm
                  key={`${profile.id}:${rows.length}`}
                  address={address}
                  initial={{
                    profileId: profile.id,
                    identifierId: "",
                    type: address ? "POSTAL_ADDRESS" : "EMAIL",
                    value: "",
                    label: "",
                  }}
                />
              </div>
            </TabsContent>
          );
        })}
        <TabsContent value="household" className="max-w-2xl space-y-3 border-t pt-4">
          <h2 className="text-base font-semibold">Permission for another adult</h2>
          <p className="text-sm leading-6 text-muted-foreground">
            Each adult must agree before you can prepare requests for them. Check the
            invitation and permission status on the household page.
          </p>
          <Button asChild variant="outline">
            <Link href="/household">Manage household profiles</Link>
          </Button>
        </TabsContent>
        <TabsContent value="consent" className="space-y-4 border-t pt-4">
          <h2 className="text-base font-semibold">
            Consent history for {profile.displayName}
          </h2>
          <p className="max-w-prose text-sm text-muted-foreground">
            These entries show the permissions recorded at the time. Each new request
            needs its own review.
          </p>
          {consents.length === 0 ? (
            <p className="text-sm text-muted-foreground">No consent records yet.</p>
          ) : (
            <Timeline
              label="Consent records"
              events={consents.map((row) => ({
                id: row.id,
                title: `${row.purpose.replaceAll("_", " ").toLowerCase()} · ${row.method.replaceAll("_", " ").toLowerCase()}`,
                timestamp: formatStamp(row.createdAt),
                dateTime: row.createdAt.toISOString(),
                detail: <StatusBadge kind="consent" status={row.status} />,
              }))}
            />
          )}
        </TabsContent>
        <TabsContent
          value="export"
          className="grid min-w-0 items-start gap-6 border-t pt-5 @3xl:grid-cols-2"
        >
          <section className="flex min-w-0 flex-col items-start gap-3">
            <div className="space-y-1">
              <h2 className="font-heading text-[15px] font-semibold">Data export</h2>
              <p className="max-w-prose text-sm text-muted-foreground">
                Download a masked JSON copy of your account records. For queued or
                explicitly confirmed sensitive exports, use{" "}
                <Link
                  href="/settings/privacy/exports"
                  className="font-medium text-foreground underline underline-offset-4"
                >
                  Privacy settings
                </Link>
                .
              </p>
            </div>
            <Button asChild variant="outline">
              <a href="/api/account/export">Download a copy of my data</a>
            </Button>
          </section>
          <section className="flex min-w-0 flex-col items-start gap-4 border-t pt-5 @3xl:border-t-0 @3xl:border-l @3xl:pt-0 @3xl:pl-6">
            <div className="space-y-1">
              <h2 className="font-heading text-[15px] font-semibold text-destructive">
                Delete data
              </h2>
              <p className="max-w-prose text-sm text-muted-foreground">
                Deleting {profile.displayName} erases its matching details and related
                requests. Deleting your account affects every profile. Neither action can
                be undone.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <ConfirmSubmitButton
                action={deleteProfileAction}
                hidden={{ profileId: profile.id }}
                label="Delete this profile"
                title="Delete this profile"
                description={`Erase ${profile.displayName}, its identifiers and related message content. Queued work is cancelled. Linked files, reports and exports are removed or scheduled for cleanup. Minimal consent and audit proof is retained.`}
                consequences={["The profile can no longer be used for new requests."]}
                confirmationPhrase="DELETE"
                destructive
              />
              <ConfirmSubmitButton
                action={deleteAccountFromVaultAction}
                hidden={{}}
                label="Delete my account"
                title="Delete my account"
                description="This immediately blocks account access and queues permanent cleanup of personal data. It cannot be undone."
                consequences={[
                  "Active sessions are revoked and queued work is cancelled immediately.",
                  "Messages already accepted by an email provider cannot be recalled.",
                  "Minimal audit and consent proof is retained for the disclosed periods. Instance backups follow the operator’s retention policy.",
                ]}
                confirmationPhrase="DELETE"
                destructive
              />
            </div>
          </section>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function IdentifierTable({
  rows,
}: {
  rows: {
    id: string;
    type: keyof typeof IDENTIFIER_TYPE_LABELS;
    maskedPreview: string;
    isPrimary: boolean;
  }[];
}) {
  return (
    <Table scrollLabel="Profile identifiers" className="min-w-[34rem]">
      <TableHeader>
        <TableRow>
          <TableHead>Type</TableHead>
          <TableHead>Value</TableHead>
          <TableHead>Primary</TableHead>
          <TableHead>Actions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.id}>
            <TableCell>{IDENTIFIER_TYPE_LABELS[row.type]}</TableCell>
            <TableCell
              id={`value-${row.id}`}
              className="max-w-60 [overflow-wrap:anywhere] whitespace-normal"
            >
              <VaultMaskedIdentifier
                identifierId={row.id}
                maskedValue={row.maskedPreview}
                label={IDENTIFIER_TYPE_LABELS[row.type].toLowerCase()}
              />
            </TableCell>
            <TableCell>{row.isPrimary ? "Yes" : "No"}</TableCell>
            <TableCell>
              <div className="flex items-center gap-2">
                <Button asChild variant="ghost" size="sm">
                  <Link
                    href={`/vault/identifiers/${row.id}/edit`}
                    aria-describedby={`value-${row.id}`}
                  >
                    Edit
                  </Link>
                </Button>
                <ConfirmSubmitButton
                  action={deleteIdentifierAction}
                  hidden={{ identifierId: row.id }}
                  label="Delete"
                  triggerLabel={`Delete ${IDENTIFIER_TYPE_LABELS[row.type].toLowerCase()} ${row.maskedPreview}`}
                  title="Delete this identifier?"
                  description={`Deleting ${row.maskedPreview} also erases requests that used this value, including their letters and replies. This cannot be undone.`}
                  consequences={[
                    ...(["FULL_NAME", "EMAIL"].includes(row.type)
                      ? [
                          "If this matches the profile’s name or contact email, all its requests are erased. Household permission may need to be renewed.",
                        ]
                      : []),
                    "Related work is cancelled. Linked files, reports and export copies are removed or scheduled for cleanup.",
                  ]}
                  confirmationPhrase="DELETE"
                  destructive
                />
              </div>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
