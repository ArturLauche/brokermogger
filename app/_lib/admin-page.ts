import { notFound } from "next/navigation";
import { requireActorOrRedirect } from "@/lib/auth";
import { can, type Action } from "@/lib/permissions/policy";

/** Page denials must not surface as server faults or reveal operator configuration.
 * Repositories and mutations still enforce their own permission. */
export async function requireAdminPage(action: Extract<Action, `admin:${string}`>) {
  const actor = await requireActorOrRedirect();
  if (!can(actor, action).allowed) notFound();
  return actor;
}
