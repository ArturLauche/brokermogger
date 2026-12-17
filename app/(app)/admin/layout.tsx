import type { ReactNode } from "react";

import { requireAdminPage } from "@/app/_lib/admin-page";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  await requireAdminPage("admin:console:access");
  return (
    <div className="flex min-w-0 flex-col gap-5 [overflow-wrap:anywhere]">{children}</div>
  );
}
