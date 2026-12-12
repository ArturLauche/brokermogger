import * as React from "react";

import { cn } from "@/lib/utils";

function Table({
  className,
  scrollLabel,
  reflow = false,
  ...props
}: React.ComponentProps<"table"> & { scrollLabel?: string; reflow?: boolean }) {
  return (
    <div
      data-slot="table-container"
      data-reflow={reflow || undefined}
      role="region"
      aria-label={scrollLabel ?? props["aria-label"] ?? "Table"}
      tabIndex={0}
      className="@container relative w-full max-w-full min-w-0 overflow-x-auto rounded-lg border border-border bg-card"
    >
      <table
        data-slot="table"
        aria-label={props["aria-label"] ?? scrollLabel}
        className={cn(
          "w-full caption-bottom text-sm tabular-nums pointer-fine:md:text-[13px]",
          className
        )}
        {...props}
      />
    </div>
  );
}

function TableHeader({ className, ...props }: React.ComponentProps<"thead">) {
  return (
    <thead
      data-slot="table-header"
      className={cn("bg-muted/45 [&_tr]:border-b [&_tr]:hover:bg-transparent", className)}
      {...props}
    />
  );
}

function TableBody({ className, ...props }: React.ComponentProps<"tbody">) {
  return (
    <tbody
      data-slot="table-body"
      className={cn("[&_tr:last-child]:border-0", className)}
      {...props}
    />
  );
}

function TableFooter({ className, ...props }: React.ComponentProps<"tfoot">) {
  return (
    <tfoot
      data-slot="table-footer"
      className={cn("border-t bg-muted/50 font-medium [&>tr]:last:border-b-0", className)}
      {...props}
    />
  );
}

function TableRow({ className, ...props }: React.ComponentProps<"tr">) {
  return (
    <tr
      data-slot="table-row"
      className={cn(
        "border-b border-border/80 transition-colors duration-100 hover:bg-muted/40 has-aria-expanded:bg-muted/40 data-[state=selected]:bg-accent/60",
        className
      )}
      {...props}
    />
  );
}

function TableHead({ className, ...props }: React.ComponentProps<"th">) {
  return (
    <th
      data-slot="table-head"
      scope="col"
      className={cn(
        "h-9 px-3.5 text-left align-middle text-xs font-medium whitespace-nowrap text-muted-foreground [&:has([role=checkbox])]:pr-0",
        className
      )}
      {...props}
    />
  );
}

function TableCell({
  className,
  mobileLabel,
  children,
  ...props
}: React.ComponentProps<"td"> & { mobileLabel?: string }) {
  return (
    <td
      data-slot="table-cell"
      className={cn(
        "px-3.5 py-2.5 align-middle whitespace-nowrap [&_a]:inline-flex [&_a]:min-h-11 [&_a]:items-center md:[&_a]:min-h-8 [&:has([role=checkbox])]:pr-0",
        className
      )}
      {...props}
    >
      {mobileLabel && (
        <span
          data-slot="table-cell-label"
          aria-hidden="true"
          className="text-[13px] text-muted-foreground"
        >
          {mobileLabel}
        </span>
      )}
      {children}
    </td>
  );
}

function TableCaption({ className, ...props }: React.ComponentProps<"caption">) {
  return (
    <caption
      data-slot="table-caption"
      className={cn("mt-4 text-sm text-muted-foreground", className)}
      {...props}
    />
  );
}

export {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableHead,
  TableRow,
  TableCell,
  TableCaption,
};
