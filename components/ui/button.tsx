import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "group/button inline-flex max-w-full shrink-0 items-center justify-center rounded-md border border-transparent bg-clip-padding text-sm font-medium text-center leading-snug whitespace-normal [overflow-wrap:anywhere] transition-[background-color,border-color,color,box-shadow,transform] duration-150 outline-none select-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring motion-safe:active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-45 aria-invalid:border-destructive aria-invalid:ring-2 aria-invalid:ring-destructive/25 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground shadow-[0_1px_2px_0_rgb(0_0_0_/_0.08)] hover:bg-primary/88 dark:shadow-none",
        outline:
          "border-border bg-card text-foreground shadow-[0_1px_2px_0_rgb(0_0_0_/_0.03)] hover:border-foreground/25 hover:bg-accent/70 aria-expanded:bg-accent dark:shadow-none dark:hover:border-foreground/30 dark:hover:bg-accent",
        secondary:
          "border-border/70 bg-secondary text-secondary-foreground hover:bg-accent aria-expanded:bg-accent",
        ghost:
          "hover:bg-accent hover:text-foreground aria-expanded:bg-accent aria-expanded:text-foreground",
        destructive:
          "border-destructive/25 bg-destructive/10 text-destructive hover:bg-destructive/18 focus-visible:outline-destructive dark:border-destructive/40 dark:bg-destructive/12 dark:text-red-200 dark:hover:bg-destructive/20",
        link: "text-foreground underline-offset-4 hover:underline",
      },
      size: {
        default: "min-h-11 gap-2 px-3.5 py-1.5 pointer-fine:md:min-h-9",
        xs: "min-h-11 gap-1 px-2 text-xs pointer-fine:md:min-h-7 [&_svg:not([class*='size-'])]:size-3.5",
        sm: "min-h-11 gap-1.5 px-3 py-1 text-[13px] pointer-fine:md:min-h-8 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "min-h-11 gap-2 px-5 text-sm pointer-fine:md:min-h-10",
        icon: "size-11 pointer-fine:md:size-9",
        "icon-xs":
          "size-11 pointer-fine:md:size-7 [&_svg:not([class*='size-'])]:size-3.5",
        "icon-sm": "size-11 pointer-fine:md:size-8 [&_svg:not([class*='size-'])]:size-4",
        "icon-lg": "size-11 pointer-fine:md:size-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot.Root : "button";

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
