/**
 * Message builders.
 *
 * The provider adapters share these builders so that the mock, sandbox and
 * production paths produce byte identical content. Broker request bodies are
 * rendered by the template layer and only passed through here, magic link and
 * notification copy lives in this module.
 *
 * Tone rules from AGENTS.md apply: calm, factual, no urgency tricks, no emojis.
 */
import { env } from "@/lib/config/env";
import { sha256Hex } from "@/lib/security/crypto";
import { escapeHtml, formatAddress, parseAddress } from "@/lib/security/sanitize";

import type {
  BrokerRequestEmailInput,
  EmailAddress,
  EmailMessage,
  MagicLinkEmailInput,
  NotificationEmailInput,
} from "./types";

/** Validated `From` header for this instance, built from `EMAIL_FROM`. */
export function instanceFromAddress(): string {
  const parsed = parseAddress(env.EMAIL_FROM);
  return parsed.displayName
    ? formatAddress(parsed.address, parsed.displayName)
    : formatAddress(parsed.address);
}

export function instanceReplyToAddress(): string | undefined {
  return env.EMAIL_REPLY_TO;
}

function formatUtc(value: Date): string {
  return `${value.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

function minutesUntil(value: Date, now = new Date()): number {
  return Math.max(Math.round((value.getTime() - now.getTime()) / 60_000), 1);
}

export function buildMagicLinkMessage(input: MagicLinkEmailInput): EmailMessage {
  const minutes = minutesUntil(input.expiresAt);
  const action = "Sign in to Brokermogger";
  const intro = "Use this link to sign in to your Brokermogger account.";
  const expiry = `This link works once and expires in about ${minutes} ${
    minutes === 1 ? "minute" : "minutes"
  } (${formatUtc(input.expiresAt)}).`;
  const unsolicited = "If you did not request this link, you can ignore this email.";
  const requestHint = input.requestIpHint && `Requested from: ${input.requestIpHint}`;
  const url = escapeHtml(input.url);

  const paragraphs = [intro, `${action}:\n${input.url}`, expiry];
  if (requestHint) paragraphs.push(requestHint);
  paragraphs.push(unsolicited);

  return {
    to: input.to,
    subject: "Your Brokermogger sign in link",
    text: paragraphs.join("\n\n"),
    // Keep the styling inline for outbound validation and mail clients that strip the head.
    html: `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <meta name="supported-color-schemes" content="light dark">
  <title>Your Brokermogger sign in link</title>
</head>
<body style="margin:0;padding:0;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="color-scheme:light dark;background-color:#f4f4f4;background-color:light-dark(#f4f4f4,#121212);font-family:Arial,Helvetica,sans-serif;">
    <tr>
      <td align="center" style="padding:24px 12px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;table-layout:fixed;border-radius:12px;background-color:#ffffff;background-color:light-dark(#ffffff,#1e1e1e);color:#222222;color:light-dark(#222222,#f2f2f2);">
          <tr>
            <td style="padding:24px 24px 0;text-align:left;">
              <p style="margin:0;padding-bottom:16px;border-bottom:1px solid #d6d6d6;border-bottom-color:light-dark(#d6d6d6,#555555);font-size:16px;line-height:24px;font-weight:bold;">Brokermogger</p>
            </td>
          </tr>
          <tr>
            <td style="padding:24px;text-align:left;font-size:16px;line-height:24px;">
              <h1 style="margin:0 0 12px;font-size:26px;line-height:32px;">Your sign-in link</h1>
              <p style="margin:0 0 20px;">${intro}</p>
              <p style="margin:0 0 16px;">
                <a href="${url}" style="display:inline-block;padding:12px 18px;border-radius:6px;background-color:#222222;background-color:light-dark(#222222,#f2f2f2);color:#ffffff;color:light-dark(#ffffff,#1e1e1e);font-weight:bold;text-decoration:none;">${action}</a>
              </p>
              <p style="margin:0 0 20px;">${expiry}</p>
              <p style="margin:0 0 20px;padding:12px 14px;border:1px solid #d6d6d6;border-color:light-dark(#d6d6d6,#555555);border-radius:6px;font-size:14px;line-height:21px;">
                If the button does not work, copy and paste this link into your browser.<br>
                <a href="${url}" style="color:#222222;color:light-dark(#222222,#f2f2f2);text-decoration:underline;word-wrap:break-word;overflow-wrap:anywhere;word-break:break-all;">${url}</a>
              </p>
              ${requestHint ? `<p style="margin:0 0 12px;">${escapeHtml(requestHint)}</p>` : ""}
              <p style="margin:0;">${unsolicited}</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`,
    purpose: "MAGIC_LINK",
    idempotencyKey: `magic-link-${sha256Hex(input.url).slice(0, 32)}`,
    tags: { purpose: "magic_link" },
  };
}

export function buildBrokerRequestMessage(input: BrokerRequestEmailInput): EmailMessage {
  return {
    to: input.to,
    subject: input.subject,
    text: input.text,
    replyTo: input.replyTo,
    purpose: input.isFollowUp ? "BROKER_FOLLOW_UP" : "BROKER_REQUEST",
    idempotencyKey: `request-${input.removalRequestId}-${input.attempt}-${
      input.isFollowUp ? "follow-up" : "initial"
    }`,
    tags: {
      purpose: input.isFollowUp ? "broker_follow_up" : "broker_request",
      attempt: String(input.attempt),
    },
  };
}

export interface ConsentInviteEmailInput {
  to: EmailAddress;
  acceptUrl: string;
  requesterDisplayName: string;
  expiresAt: Date;
}

export function buildConsentInviteMessage(input: ConsentInviteEmailInput): EmailMessage {
  const minutes = minutesUntil(input.expiresAt);
  const lines = [
    `${input.requesterDisplayName} asked to manage privacy requests on your behalf in Brokermogger.`,
    "",
    "If you are an adult and you agree, open this link:",
    input.acceptUrl,
    "",
    `The link can be used once and expires in about ${minutes} minutes (${formatUtc(
      input.expiresAt
    )}).`,
    "",
    "You can agree or decline on that page. Nothing is sent to a data broker until you agree and the account holder later approves a request.",
    "",
    "If you were not expecting this message, you can ignore it.",
  ];

  return {
    to: input.to,
    subject: "Confirm household privacy requests in Brokermogger",
    text: lines.join("\n"),
    purpose: "CONSENT_INVITE",
    idempotencyKey: `consent-invite-${sha256Hex(input.acceptUrl).slice(0, 32)}`,
    tags: { purpose: "consent_invite" },
  };
}

export function buildNotificationMessage(input: NotificationEmailInput): EmailMessage {
  const message: EmailMessage = {
    to: input.to,
    subject: input.subject,
    text: input.text,
    purpose: "NOTIFICATION",
    idempotencyKey: `notification-${input.notificationId}`,
    tags: { purpose: "notification" },
  };

  if (input.html !== undefined) {
    message.html = input.html;
  }

  return message;
}
