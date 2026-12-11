/**
 * Human-readable labels used inside generated letters and the UI.
 * Keep in sync with StatusBadge where the same concept is shown on screen.
 */
import type { IdentifierType, RequestChannel, RequestType } from "@prisma/client";
import type { BrokerChoice } from "@/lib/brokers/choices";

export const BROKER_CHOICE_LABELS: Record<BrokerChoice["route"], string> = {
  manual: "Manual option — you submit it yourself",
  email: "Email option · reviewed contact address",
  practice: "Practice only — fictional broker, nothing is sent",
};

export const NO_RECOMMENDED_BROKERS =
  "No broker matches this search with a usable contact method for this location and request type. Try a different search or request type. Email sending must also be switched on for this instance.";
export const MORE_BROKER_CHOICES =
  "No matching brokers on this page. Go to the next page to see more.";

/**
 * How a request can reach the broker, in plain words. These describe the
 * route, not whether anything has been sent: manual routes are never sent
 * by this instance, and email sending still needs your approval and the
 * instance sending switch to be on.
 */
export const REQUEST_CHANNEL_LABELS: Record<RequestChannel, string> = {
  EMAIL: "Email option",
  WEB_FORM: "Web form — you submit it yourself",
  API: "Published API",
  POSTAL: "Post — you send it yourself",
  DROP: "California DROP platform — you submit it yourself",
};

export const IDENTIFIER_TYPE_LABELS: Record<IdentifierType, string> = {
  FULL_NAME: "Full name",
  PREVIOUS_NAME: "Previous name",
  EMAIL: "Email address",
  PHONE: "Phone number",
  POSTAL_ADDRESS: "Postal address",
  PREVIOUS_ADDRESS: "Previous address",
  APPROXIMATE_LOCATION: "Approximate location",
  USERNAME: "Username",
  OTHER: "Other identifier",
  EMPLOYER: "Employer name",
};

export const REQUEST_TYPE_LABELS: Record<RequestType, string> = {
  DELETION: "deletion",
  ACCESS: "access",
  CORRECTION: "correction",
  OBJECTION: "objection",
  OPT_OUT: "opt out",
  SUPPRESSION: "suppression",
  CONSENT_WITHDRAWAL: "consent withdrawal",
  FOLLOW_UP: "follow up",
  FINAL_REMINDER: "final reminder",
  ESCALATION: "escalation",
};

export const APPROVAL_CHECKBOX_LABEL =
  "I have reviewed the profile, consent status, destination, legal basis and final request text.";
