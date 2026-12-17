import { PageLoading } from "@/components/common/loading-state";

export default function Loading() {
  return (
    <>
      <noscript>
        <p role="status">
          The broker directory needs JavaScript to finish loading. Enable it and reload
          this page, or open a saved access request link directly.
        </p>
      </noscript>
      <PageLoading title="Brokers" label="Loading broker readiness and sources…" table />
    </>
  );
}
