/** Plain correspondence, masked until a deliberate reveal; never executes broker HTML. */
export function LetterPreview({
  subject,
  body,
  locale,
  label = "Reveal request text (contains personal data)",
}: {
  subject: string;
  body: string;
  locale: string | undefined;
  label?: string;
}) {
  return (
    <details className="group min-w-0 rounded-lg border border-border bg-card">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-medium transition-colors hover:bg-muted/40 md:min-h-10 [&::-webkit-details-marker]:hidden">
        <span>{label}</span>
        <span
          aria-hidden="true"
          className="text-xs font-normal text-muted-foreground transition-transform duration-150 group-open:rotate-180"
        >
          ▾
        </span>
      </summary>
      <div className="border-t border-border bg-background/60 px-5 py-6">
        <div className="max-w-prose space-y-5 text-[15px] leading-7 [overflow-wrap:anywhere]">
          <div className="border-b border-border/80 pb-3">
            <p className="text-sm font-medium text-foreground">
              <span className="font-normal text-muted-foreground">Subject: </span>
              <bdi lang={locale}>{subject}</bdi>
            </p>
          </div>
          <div
            lang={locale}
            dir="auto"
            className="whitespace-pre-wrap text-foreground/95"
          >
            {body}
          </div>
        </div>
      </div>
    </details>
  );
}
