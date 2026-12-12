import { PRIVILEGED_ROLES, type NavItem } from "@/components/layout/navigation";
import type { ActorContext } from "@/lib/permissions/actor";
import { can, type Action } from "@/lib/permissions/policy";

const sections = [
  ["broker", "Broker catalogue", "/admin/brokers", "catalogue"],
  ["broker", "Germany routes", "/admin/brokers/germany", "inventory"],
  ["template", "Templates", "/admin/templates", "templates"],
  ["legalRule", "Legal rules", "/admin/legal-rules", "legal"],
  ["job", "Jobs", "/admin/jobs", "jobs"],
  ["audit", "Audit log", "/admin/audit", "audit"],
  ["settings", "Instance settings", "/admin/settings", "settings"],
] as const satisfies readonly [string, string, string, NavItem["icon"]][];

export function operatorNavigation(actor: ActorContext): NavItem[] {
  return sections
    .filter(([section]) => {
      const permission: Action = `admin:${section}:read`;
      return can(actor, permission).allowed;
    })
    .map(([, label, href, icon]) => ({
      href,
      label,
      icon,
      group: "administration",
      roles: PRIVILEGED_ROLES,
    }));
}
