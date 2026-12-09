/**
 * Layout wrapper for the landing page sections.
 *
 * Keeps every section aligned on the same `max-w-6xl` architectural grid and
 * guarantees the heading order: the page owns one `h1` in the hero, each
 * section owns one `h2`, and items inside a section use `h3`.
 */
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export interface SectionProps {
  id: string;
  title: string;
  description?: ReactNode;
  aside?: ReactNode;
  layout?: "stack" | "split";
  children: ReactNode;
  className?: string;
  contentClassName?: string;
}

export function Section({
  id,
  title,
  description,
  aside,
  layout = "stack",
  children,
  className,
  contentClassName,
}: SectionProps) {
  const headingId = `${id}-heading`;

  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className={cn("scroll-mt-16 border-t border-border", className)}
    >
      <div className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6 md:py-18 lg:py-20">
        {layout === "split" ? (
          <div className="grid gap-10 lg:grid-cols-[minmax(0,0.72fr)_minmax(0,1.28fr)] lg:gap-16">
            <div className="flex flex-col gap-3">
              <h2
                id={headingId}
                className="font-heading text-2xl leading-[1.15] font-semibold tracking-[-0.025em] text-balance md:text-[1.875rem]"
              >
                {title}
              </h2>
              {description ? (
                <p className="max-w-md text-[15px] leading-6 text-pretty text-muted-foreground">
                  {description}
                </p>
              ) : null}
              {aside ? <div className="pt-2">{aside}</div> : null}
            </div>
            <div className={cn("min-w-0", contentClassName)}>{children}</div>
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
              <div className="flex max-w-2xl flex-col gap-2.5">
                <h2
                  id={headingId}
                  className="font-heading text-2xl leading-[1.15] font-semibold tracking-[-0.025em] text-balance md:text-[1.875rem]"
                >
                  {title}
                </h2>
                {description ? (
                  <p className="text-[15px] leading-6 text-pretty text-muted-foreground">
                    {description}
                  </p>
                ) : null}
              </div>
              {aside ? <div className="shrink-0">{aside}</div> : null}
            </div>
            <div className={cn("mt-9", contentClassName)}>{children}</div>
          </>
        )}
      </div>
    </section>
  );
}
