import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Section({
  id,
  title,
  description,
  aside,
  children,
  className,
}: {
  id: string;
  title: string;
  description?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const headingId = `${id}-heading`;
  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className={cn("scroll-mt-16 border-t", className)}
    >
      <div className="mx-auto grid max-w-6xl items-start gap-6 px-4 py-9 sm:px-6 md:py-12 lg:grid-cols-[minmax(0,0.74fr)_minmax(0,1.66fr)] lg:gap-16">
        <div className="min-w-0 space-y-3">
          <h2
            id={headingId}
            className="font-heading text-2xl leading-[1.17] font-semibold tracking-[-0.032em] text-balance md:text-[1.75rem]"
          >
            {title}
          </h2>
          {description ? (
            <p className="max-w-prose text-sm leading-6 text-pretty text-muted-foreground">
              {description}
            </p>
          ) : null}
          {aside}
        </div>
        <div className="min-w-0">{children}</div>
      </div>
    </section>
  );
}

/** A small, scannable list of terms and their consequences. */
export function Explanations({
  items,
}: {
  items: readonly { title: string; body: string }[];
}) {
  return (
    <ul className="divide-y">
      {items.map((item) => (
        <li
          key={item.title}
          className="grid items-baseline gap-1 py-3.5 first:pt-0 last:pb-0 sm:grid-cols-[minmax(0,0.8fr)_minmax(0,1.5fr)] sm:gap-6"
        >
          <h3 className="text-[15px] leading-5 font-medium tracking-[-0.012em] text-pretty">
            {item.title}
          </h3>
          <p className="text-sm leading-6 text-pretty text-muted-foreground">
            {item.body}
          </p>
        </li>
      ))}
    </ul>
  );
}
