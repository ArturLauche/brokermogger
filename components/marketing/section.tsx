/**
 * Architectural section wrapper for the landing page.
 *
 * Aligns every band onto one continuous `max-w-6xl` hairline rail so left and
 * right edges stay identical down the entire page, while guaranteeing heading
 * hierarchy: one `h1` in the hero, one `h2` per section, `h3` inside items.
 */
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export interface SectionProps {
  id: string;
  title: string;
  description?: ReactNode;
  aside?: ReactNode;
  layout?: "stack" | "split";
  flush?: boolean;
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
  flush = false,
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
      <div className="mx-auto w-full max-w-6xl lg:border-x lg:border-border">
        {layout === "split" ? (
          <div className="grid lg:grid-cols-[minmax(0,0.68fr)_minmax(0,1.32fr)] lg:divide-x lg:divide-border">
            <div className="flex flex-col gap-3 px-4 py-10 sm:px-6 md:py-14 lg:px-8 lg:py-16">
              <h2
                id={headingId}
                className="font-heading text-2xl leading-[1.14] font-semibold tracking-[-0.025em] text-balance md:text-[1.75rem]"
              >
                {title}
              </h2>
              {description ? (
                <p className="max-w-md text-sm leading-6 text-pretty text-muted-foreground sm:text-[15px]">
                  {description}
                </p>
              ) : null}
              {aside ? <div className="pt-2">{aside}</div> : null}
            </div>
            <div
              className={cn(
                "min-w-0",
                flush
                  ? "border-t border-border lg:border-t-0"
                  : "border-t border-border px-4 py-10 sm:px-6 md:py-14 lg:border-t-0 lg:px-8 lg:py-16",
                contentClassName
              )}
            >
              {children}
            </div>
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-3 px-4 py-10 sm:px-6 md:py-12 lg:flex-row lg:items-end lg:justify-between lg:gap-12 lg:px-8 lg:py-14">
              <div className="flex max-w-2xl flex-col gap-2">
                <h2
                  id={headingId}
                  className="font-heading text-2xl leading-[1.14] font-semibold tracking-[-0.025em] text-balance md:text-[1.75rem]"
                >
                  {title}
                </h2>
                {description ? (
                  <p className="text-sm leading-6 text-pretty text-muted-foreground sm:text-[15px]">
                    {description}
                  </p>
                ) : null}
              </div>
              {aside ? <div className="shrink-0">{aside}</div> : null}
            </div>
            <div
              className={cn(
                "border-t border-border",
                flush ? "" : "px-4 py-8 sm:px-6 lg:px-8 lg:py-10",
                contentClassName
              )}
            >
              {children}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
