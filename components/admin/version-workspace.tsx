import type { ReactNode } from "react";

/** A long draft can be checked against its saved example without losing the form. */
export function VersionWorkspace({
  draft,
  preview,
  sources,
  publication,
  action,
  reference,
}: {
  draft: boolean;
  preview: ReactNode;
  sources?: ReactNode;
  publication?: ReactNode;
  action: ReactNode;
  reference: ReactNode;
}) {
  const editor = (
    <div className="min-w-0 scroll-mt-24" id="version-action">
      {action}
    </div>
  );
  const example = <div className="min-w-0 space-y-5">{preview}</div>;
  return (
    <>
      <nav
        aria-label="Version sections"
        className="flex flex-wrap gap-x-5 border-y text-sm font-medium underline-offset-4"
      >
        {draft && (
          <a
            className="inline-flex min-h-11 items-center underline"
            href="#version-action"
          >
            Edit draft
          </a>
        )}
        <a className="inline-flex min-h-11 items-center underline" href="#preview">
          Saved preview
        </a>
        {sources && (
          <a
            className="inline-flex min-h-11 items-center underline"
            href="#version-sources"
          >
            Sources
          </a>
        )}
        <a
          className="inline-flex min-h-11 items-center underline"
          href={draft ? "#publication" : "#version-action"}
        >
          {draft ? "Publication review" : "New draft"}
        </a>
        <a className="inline-flex min-h-11 items-center underline" href="#reference">
          Source and checksum
        </a>
      </nav>
      <div
        className={
          draft
            ? "grid min-w-0 items-start gap-6 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] xl:gap-9"
            : "grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,0.65fr)] lg:gap-9"
        }
      >
        {draft ? editor : example}
        <div className="min-w-0 space-y-6 border-t pt-5 lg:border-t-0 lg:pt-0">
          {draft ? example : editor}
          {sources && (
            <div id="version-sources" className="scroll-mt-24">
              {sources}
            </div>
          )}
          {draft && (
            <div id="publication" className="scroll-mt-24">
              {publication}
            </div>
          )}
          <div className="scroll-mt-24" id="reference">
            {reference}
          </div>
        </div>
      </div>
    </>
  );
}
