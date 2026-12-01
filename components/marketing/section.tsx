/**
 * Layout wrapper for the landing page sections.
 *
 * Keeps every section on the same grid and guarantees the heading order: the
 * page has one `h1` in the hero, each section owns exactly one `h2`, and the
 * items inside a section use `h3`.
 */
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export interface SectionProps {
  id: string;
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
  contentClassName?: string;
}

export function Section({
  id,
  title,
  description,
  children,
  className,
  contentClassName,
}: SectionProps) {
  const headingId = `${id}-heading`;

  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className={cn("border-t border-border", className)}
    >
      <div className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6 md:py-20">
        <div className="flex max-w-2xl flex-col gap-2.5">
          <h2
            id={headingId}
            className="font-heading text-2xl leading-tight font-semibold tracking-[-0.025em] text-balance md:text-[2rem]"
          >
            {title}
          </h2>
          {description ? (
            <p className="text-[15.5px] leading-7 text-pretty text-muted-foreground">
              {description}
            </p>
          ) : null}
        </div>
        <div className={cn("mt-9", contentClassName)}>{children}</div>
      </div>
    </section>
  );
}
