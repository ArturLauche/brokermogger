import Link from "next/link";
import type { ReactNode } from "react";
import { BrandMark } from "@/components/common/brand-mark";
import { ThemeToggle } from "@/components/common/theme-toggle";

export function SignInFrame({
  title,
  description,
  children,
}: {
  title: string;
  description: ReactNode;
  children: ReactNode;
}) {
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto flex w-full max-w-[420px] flex-1 flex-col justify-center gap-6 px-4 py-10 focus:outline-none"
    >
      <div className="flex items-center justify-between gap-2 border-b pb-4">
        <Link
          href="/"
          className="inline-flex min-h-11 items-center gap-2 font-heading text-sm font-semibold tracking-[-0.02em]"
        >
          <BrandMark className="size-[18px]" />
          Brokermogger
        </Link>
        <ThemeToggle />
      </div>
      <div className="space-y-2">
        <h1 className="font-heading text-2xl font-semibold tracking-[-0.025em] text-balance">
          {title}
        </h1>
        <p className="text-sm leading-6 text-pretty text-muted-foreground">
          {description}
        </p>
      </div>
      {children}
      <Link
        href="/"
        className="inline-flex min-h-11 w-fit items-center text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
      >
        Back to the start page
      </Link>
    </main>
  );
}
