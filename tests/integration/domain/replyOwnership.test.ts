import { expect, it } from "vitest";
import { getOwnedRequest } from "@/lib/db/repositories/requests";
import { loadAccountExportPage } from "@/lib/db/repositories/accountExportData";
import {
  getOwnedResponse,
  listOwnedResponses,
  searchResponseRequestChoices,
} from "@/lib/db/repositories/responses";
import { generateRequests } from "@/lib/requests/lifecycle";
import { testPrisma as db } from "../../helpers/db";
import { workflowFixture, workflowProfileFixture } from "../../helpers/workflow";

it("keeps a mismatched imported reply out of both owners’ request details", async () => {
  const owner = await workflowFixture();
  const foreign = await workflowProfileFixture();
  const { requestIds } = await generateRequests(owner.actor, owner.input);
  const reply = await db.brokerResponse.create({
    data: {
      userId: foreign.user.id,
      removalRequestId: requestIds[0]!,
      brokerId: owner.brokers[0]!.id,
      receivedAt: new Date(),
      classification: "CONFIRMED_COMPLETED",
    },
  });
  const request = await getOwnedRequest(owner.actor, requestIds[0]!);
  expect.soft(request.responses).toHaveLength(0);
  expect.soft(request._count.responses).toBe(0);
  expect.soft((await listOwnedResponses(foreign.actor)).items).toHaveLength(0);
  expect
    .soft(
      JSON.stringify(
        await loadAccountExportPage(foreign.actor, {
          userId: foreign.user.id,
          mode: "MASKED",
          section: "responses",
          cutoff: new Date(),
        })
      )
    )
    .not.toContain(request.id);
  await expect(getOwnedResponse(foreign.actor, reply.id)).rejects.toMatchObject({
    code: "NOT_FOUND",
  });
});

it("never offers a request backed by another owner’s profile when matching a reply", async () => {
  const owner = await workflowFixture();
  const foreign = await workflowProfileFixture();
  const { requestIds } = await generateRequests(owner.actor, owner.input);
  const id = requestIds[0]!;
  const request = await getOwnedRequest(owner.actor, id);
  const query = { q: request.externalReference! };
  const choices = async (actor: typeof owner.actor) =>
    (await searchResponseRequestChoices(actor, query)).items.map((item) => item.id);
  expect(await choices(owner.actor)).toEqual([id]);
  expect(await choices(foreign.actor)).toEqual([]);
  await db.removalRequest.update({
    where: { id },
    data: { profileId: foreign.profile.id },
  });
  expect.soft(await choices(owner.actor)).toEqual([]);
  expect.soft(await choices(foreign.actor)).toEqual([]);
});
