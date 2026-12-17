import { PageLoading } from "@/components/common/loading-state";

export default function AdminSetupLoading() {
  return (
    <PageLoading
      title="Instance setup"
      label="Loading setup checks and request readiness…"
      table
    />
  );
}
