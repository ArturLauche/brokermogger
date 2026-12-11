/**
 * Human readable sign in link lifetime ("1 minute", "15 minutes").
 *
 * Shared by the sign in form and the check your email confirmation so the
 * rounding and singular/plural handling cannot drift between the two
 * screens. At the valid minimum TTL of 60 seconds this renders
 * "1 minute", never "1 minutes".
 */
export function formatMagicLinkExpiry(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  return `${minutes} minute${minutes === 1 ? "" : "s"}`;
}
