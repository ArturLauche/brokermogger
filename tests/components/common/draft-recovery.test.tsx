import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import EditDraftPage from "@/app/(app)/requests/[id]/edit/page";
import { GERMANY_POSTAL_RIGHTS } from "@/lib/brokers/requirements";
import { testActor } from "../../helpers/actor";

const { load, readEnvelope } = vi.hoisted(() => ({
  load: vi.fn(),
  readEnvelope: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ requireActorOrRedirect: () => testActor("owner") }));
vi.mock("@/app/_lib/private-request", () => ({ loadPrivateRequest: load }));
// All three fixtures represent pre-upgrade drafts without an exact field digest.
vi.mock("@/lib/requests/identity", () => ({ hasReviewedInputs: () => false }));
vi.mock("@/lib/requests/envelope", () => ({ readApprovalEnvelope: readEnvelope }));
vi.mock("@/app/(app)/requests/actions", () => ({ returnToDraftAction: vi.fn() }));
vi.mock("@/app/(app)/requests/[id]/edit/actions", () => ({ saveDraftAction: vi.fn() }));

async function openDraft(postal: boolean, chosen: boolean) {
  readEnvelope.mockReturnValue({
    postalReply: chosen ? { matchingIdentifierId: "match" } : undefined,
  });
  load.mockResolvedValue({
    id: "letter",
    userId: "owner",
    brokerId: "broker",
    status: "DRAFT",
    requestType: "ACCESS",
    broker: {
      legalName: "Example",
      isDemoData: false,
      seedSources: postal ? [{ sourceUrl: GERMANY_POSTAL_RIGHTS.access.sourceUrl }] : [],
    },
    profile: { displayName: "Example" },
    channel: postal ? "POSTAL" : "EMAIL",
    outboundEmails: [],
    snapshots: [
      {
        id: "old",
        version: 1,
        envelopeHash: "synthetic",
        variables: {},
        subject: "Private subject",
        body: "Private letter",
      },
    ],
  });
  render(await EditDraftPage({ params: Promise.resolve({ id: "letter" }) }));
  expect(screen.queryByText("Private letter")).not.toBeInTheDocument();
}
it("directs a legacy postal draft missing a reply choice to the same broker and request type", async () => {
  await openDraft(true, false);
  expect(screen.getByRole("link", { name: "Start a new request" })).toHaveAttribute(
    "href",
    "/requests/new?brokers=broker&type=ACCESS"
  );
  expect(screen.queryByRole("button", { name: /Regenerate/ })).not.toBeInTheDocument();
  expect(screen.queryByText(/Reapply any edits/)).not.toBeInTheDocument();
});
it("keeps a legacy postal letter with a reply choice template-only", async () => {
  await openDraft(true, true);
  expect(screen.getByText(/reviewed template/)).toBeVisible();
  expect(screen.getByRole("button", { name: /Regenerate/ })).toBeEnabled();
  expect(screen.queryByText(/Reapply any edits/)).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Request letter")).not.toBeInTheDocument();
});
it("keeps recovery instructions for editable routes", async () => {
  await openDraft(false, false);
  expect(screen.getByText(/Reapply any edits/)).toBeVisible();
  expect(screen.getByRole("button", { name: /Regenerate/ })).toBeEnabled();
});
