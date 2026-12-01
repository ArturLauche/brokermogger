/**
 * Empty state for lists, tables and cards.
 *
 * Every screen in the product needs one, so the shape is fixed: an icon that
 * is decorative only, a heading, an explanation of what the user can do next
 * and at most two actions. The heading level is a prop because an empty state
 * can sit under an `h1` or inside a card that already has an `h2`.
 */
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

export interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  /** Primary action, usually a `Button`. */
  action?: ReactNode;
  /** Secondary action, usually a link styled as a ghost button. */
  secondaryAction?: ReactNode;
  headingLevel?: 2 | 3 | 4;
  className?: string;
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  secondaryAction,
  headingLevel = 2,
  className,
}: EmptyStateProps) {
  const Heading = `h${headingLevel}` as const;

  return (
    <div
      data-slot="empty-state"
      className={cn(
        "flex flex-col items-start gap-4 rounded-lg border border-dashed border-border bg-card/60 p-6",
        className
      )}
    >
      <div className="flex max-w-prose flex-col gap-1.5">
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className="flex size-8 shrink-0 items-center justify-center rounded-md border border-border bg-muted/60 text-muted-foreground"
          >
            <Icon className="size-4" />
          </span>
          <Heading className="font-heading text-[15px] font-semibold tracking-[-0.01em]">
            {title}
          </Heading>
        </div>
        <p className="text-sm leading-6 text-pretty text-muted-foreground">
          {description}
        </p>
      </div>
      {action || secondaryAction ? (
        <div className="flex flex-wrap items-center gap-2">
          {action}
          {secondaryAction}
        </div>
      ) : null}
    </div>
  );
}
