/**
 * Header of the public pages.
 *
 * Pure markup with no client state so that the landing page keeps working
 * without JavaScript. Section links are absolute (`/#how-it-works`) so the
 * same header can sit on the 404 and error pages.
 */
import Link from "next/link";

import { BrandMark } from "@/components/common/brand-mark";
import { ThemeToggle } from "@/components/common/theme-toggle";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface PublicNavLink {
  href: string;
  label: string;
}

export const LANDING_SECTION_LINKS: readonly PublicNavLink[] = [
  { href: "/#how-it-works", label: "How it works" },
  { href: "/#coverage", label: "Where it works" },
  { href: "/#limitations", label: "Limitations" },
  { href: "/#security", label: "Security" },
  { href: "/#faq", label: "Questions" },
];

export interface PublicHeaderProps {
  links?: readonly PublicNavLink[];
  /**
   * "split" preserves the existing Log in / Sign up buttons on secondary public
   * routes. "single" renders one Sign in action matching the passwordless
   * /login handoff on the landing page.
   */
  authMode?: "split" | "single";
  className?: string;
}

export function PublicHeader({
  links = LANDING_SECTION_LINKS,
  authMode = "split",
  className,
}: PublicHeaderProps) {
  return (
    <header
      className={cn(
        "sticky top-0 z-30 border-b border-border bg-background/95 supports-[backdrop-filter]:bg-background/85 supports-[backdrop-filter]:backdrop-blur-sm",
        className
      )}
    >
      <a
        href="#main-content"
        className="sr-only rounded-lg bg-background px-3 py-2 text-sm font-medium ring-2 ring-ring focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50"
      >
        Skip to main content
      </a>
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-1.5 px-4 sm:gap-5 sm:px-6">
        <Link
          href="/"
          className="inline-flex min-w-0 shrink items-center gap-1.5 font-heading text-sm font-semibold tracking-[-0.02em] text-foreground sm:gap-2 sm:text-[15px]"
        >
          <BrandMark className="size-4 sm:size-[18px]" />
          <span className="truncate">Brokermogger</span>
        </Link>

        {links.length > 0 ? (
          <nav aria-label="Page sections" className="ml-auto hidden lg:block">
            <ul className="flex items-center gap-0.5">
              {links.map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className="inline-flex min-h-11 items-center rounded-md px-2.5 text-sm text-muted-foreground transition-colors duration-150 hover:bg-accent hover:text-foreground pointer-fine:min-h-9"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}

        <div
          className={cn(
            "ml-auto flex shrink-0 items-center gap-1 sm:gap-2",
            links.length > 0 && "lg:ml-0 lg:border-l lg:pl-4"
          )}
        >
          <ThemeToggle />
          {authMode === "single" ? (
            <Button asChild size="sm" className="px-3 sm:px-3.5">
              <Link href="/login">Sign in</Link>
            </Button>
          ) : (
            <>
              <Button asChild variant="ghost" size="sm" className="px-2 sm:px-3">
                <Link href="/login">Log in</Link>
              </Button>
              <Button asChild size="sm" className="px-2.5 sm:px-3">
                <Link href="/login">Sign up</Link>
              </Button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
