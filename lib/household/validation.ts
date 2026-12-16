import { entityIdSchema, optionalEntityIdSchema } from "@/lib/validation/ids";
import { HouseholdRelationship, HouseholdConsentStatus } from "@prisma/client";
import { z } from "zod";
import { profileInputSchema } from "@/lib/profiles/validation";

export const invitationVersionSchema = z
  .object({
    memberId: entityIdSchema,
    profileId: entityIdSchema,
    consentId: optionalEntityIdSchema,
    expectedStatus: z.union([z.enum(HouseholdConsentStatus), z.literal("NONE")]),
  })
  .strict();
export const withdrawalSchema = invitationVersionSchema
  .extend({
    intent: z.enum(["cancel", "withdraw"]),
  })
  .refine(
    (row) =>
      row.consentId !== null &&
      row.expectedStatus === (row.intent === "cancel" ? "PENDING" : "VERIFIED"),
    "Review the current invitation first."
  );
export type InvitationVersion = z.infer<typeof invitationVersionSchema>;
export type Withdrawal = z.infer<typeof withdrawalSchema>;

export const invitationTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43,128}$/);
export const householdInvitationSchema = z.object({
  profile: profileInputSchema,
  relationship: z
    .enum(HouseholdRelationship)
    .refine((value) => value !== "SELF", "Choose the relationship to this adult."),
  adultConfirmed: z.literal(true, {
    error: "Confirm that this person is an adult and asked for an invitation.",
  }),
});
export const householdDecisionSchema = z
  .object({
    token: invitationTokenSchema,
    decision: z.enum(["agree", "decline", "revoke"]),
    adultConfirmed: z.boolean().default(false),
    residencyConfirmed: z.boolean().default(false),
    ipHash: z.string().max(128).nullable(),
    userAgentHash: z.string().max(128).nullable(),
  })
  .superRefine((input, context) => {
    if (input.decision !== "agree") return;
    if (!input.adultConfirmed)
      context.addIssue({
        code: "custom",
        path: ["adultConfirmed"],
        message: "Confirm that you are an adult and the invitation is for you.",
      });
    if (!input.residencyConfirmed)
      context.addIssue({
        code: "custom",
        path: ["residencyConfirmed"],
        message: "Confirm that the displayed residence is correct.",
      });
  });
export type HouseholdInvitationInput = z.infer<typeof householdInvitationSchema>;
export type HouseholdDecisionInput = z.infer<typeof householdDecisionSchema>;
