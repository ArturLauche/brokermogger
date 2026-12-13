import { PageLoading } from "@/components/common/loading-state";

export default function Loading() {
  return (
    <PageLoading title="Brokers" label="Loading broker readiness and sources…" table />
  );
}
