"use client";

/**
 * Frame of every authenticated screen: skip link, sidebar navigation, header
 * with the profile switcher and the account menu, and the main region.
 *
 * This component is purely presentational. It receives the signed in user, the
 * profiles and the navigation as props and never reads the session itself, so
 * the authenticated layout can decide how the data is loaded and how a profile
 * change is persisted.
 */
import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRightIcon, MenuIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

import {
  NAV_ICONS,
  groupNavItems,
  isNavItemActive,
  visibleNavItems,
  type AppRole,
  type NavItem,
} from "./navigation";
import { ProfileSwitcher, type ProfileSummary } from "./profile-switcher";
import { UserMenu } from "./user-menu";
import { BrandMark } from "@/components/common/brand-mark";
import { LinkPending, LinkPendingProvider } from "@/components/common/link-pending";
import { ThemeToggle } from "@/components/common/theme-toggle";

export interface AppShellUser {
  displayName: string;
  maskedEmail: string;
  role: AppRole;
}

export interface AppShellProps {
  user: AppShellUser;
  profiles: ProfileSummary[];
  activeProfileId: string | null;
  navItems: readonly NavItem[];
  children: React.ReactNode;
  onProfileChange?: (id: string) => void | Promise<void>;
}

export function AppShell(props: AppShellProps) {
  return (
    <LinkPendingProvider>
      <WorkspaceShell {...props} />
    </LinkPendingProvider>
  );
}

function WorkspaceShell({
  user,
  profiles,
  activeProfileId,
  navItems,
  children,
  onProfileChange,
}: AppShellProps) {
  const pathname = usePathname();
  const [mobileNavOpen, setMobileNavOpen] = React.useState(false);
  const operator = pathname === "/admin" || pathname?.startsWith("/admin/");
  const items = visibleNavItems(navItems, user.role).filter(
    (item) => operator || item.group !== "administration" || item.href === "/admin"
  );
  const groups = groupNavItems(items);
  if (operator)
    groups.sort(
      (a, b) =>
        Number(b.group === "administration") - Number(a.group === "administration")
    );
  // Pick only the most specific route, including nested operator pages.
  const current = items
    .filter((item) => isNavItemActive(item, pathname))
    .sort((a, b) => b.href.length - a.href.length)[0];
  const currentGroup = groups.find((group) => group.group === current?.group);

  const navigation = (
    <div className="flex flex-col gap-4">
      {groups.map((group) => (
        <div key={group.group} className="flex flex-col gap-0.5">
          <p className="px-2.5 pb-1 text-xs font-medium text-muted-foreground">
            {group.label}
          </p>
          <ul className="flex flex-col gap-0.5">
            {group.items.map((item) => {
              const Icon = NAV_ICONS[item.icon];
              const active = item === current;

              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    onClick={() => setMobileNavOpen(false)}
                    className={cn(
                      "group flex min-h-11 items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm transition-colors duration-100 pointer-fine:md:min-h-8 pointer-fine:md:text-[13px]",
                      "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                      active
                        ? "bg-sidebar-accent font-semibold text-sidebar-accent-foreground"
                        : "text-sidebar-foreground/80"
                    )}
                  >
                    <Icon
                      aria-hidden="true"
                      className={cn(
                        "size-4 shrink-0 transition-colors",
                        active
                          ? "text-foreground"
                          : "text-muted-foreground group-hover:text-foreground"
                      )}
                    />
                    <span className="truncate">{item.label}</span>
                    <LinkPending />
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );

  return (
    <div className="flex min-h-dvh w-full min-w-0 flex-col">
      <a
        href="#main-content"
        className="sr-only rounded-lg bg-background px-3 py-2 text-sm font-medium ring-2 ring-ring focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50"
      >
        Skip to main content
      </a>

      <header className="sticky top-0 z-30 flex min-h-14 shrink-0 items-center gap-1 border-b bg-card px-2 md:gap-3 md:pr-5 md:pl-0">
        <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
          <SheetTrigger asChild>
            <Button type="button" variant="ghost" size="icon" className="md:hidden">
              <MenuIcon aria-hidden="true" />
              <span className="sr-only">Open navigation</span>
            </Button>
          </SheetTrigger>
          <SheetContent side="left" className="w-72 max-w-[85vw] p-0">
            <SheetHeader className="pr-14">
              <SheetTitle className="flex items-center gap-2">
                <BrandMark />
                <span aria-hidden="true">Brokermogger</span>
                <span className="sr-only">Navigation</span>
              </SheetTitle>
              <SheetDescription className="sr-only">
                Sections of this instance.
              </SheetDescription>
            </SheetHeader>
            <nav aria-label="Main" className="overflow-y-auto px-3 pb-6">
              {navigation}
            </nav>
          </SheetContent>
        </Sheet>

        <Link
          href="/dashboard"
          className="hidden min-h-14 w-55 shrink-0 items-center gap-2 border-r bg-sidebar px-5 font-heading text-[15px] font-semibold tracking-[-0.025em] text-foreground md:inline-flex"
        >
          <BrandMark className="size-5" />
          <span className="truncate">Brokermogger</span>
        </Link>

        {current && currentGroup ? (
          <div className="hidden min-w-0 items-center gap-2 pl-4 text-[13px] text-muted-foreground md:flex">
            <span className="hidden lg:inline">{currentGroup.label}</span>
            <ChevronRightIcon aria-hidden="true" className="hidden size-3.5 lg:block" />
            <span className="truncate font-medium text-foreground">{current.label}</span>
          </div>
        ) : null}
        <div className="min-w-0 flex-1 md:ml-auto md:flex-none">
          <ProfileSwitcher
            className="w-full max-w-none md:w-auto md:max-w-64"
            profiles={profiles}
            activeProfileId={activeProfileId}
            {...(onProfileChange ? { onProfileChange } : {})}
          />
        </div>
        <div className="flex shrink-0 items-center gap-0.5 md:border-l md:pl-3">
          <ThemeToggle />
          <UserMenu {...user} />
        </div>
      </header>

      <div className="flex min-w-0 flex-1">
        <aside className="hidden w-55 shrink-0 border-r border-sidebar-border bg-sidebar md:block">
          <nav
            aria-label="Main"
            className="sticky top-[3.5625rem] max-h-[calc(100dvh-3.5625rem)] overflow-y-auto overscroll-contain px-3 py-5"
          >
            {navigation}
          </nav>
        </aside>

        <main
          id="main-content"
          tabIndex={-1}
          className="@container min-w-0 flex-1 px-4 py-5 focus:outline-none md:px-7 md:py-7 xl:px-9"
        >
          <div className="mx-auto flex w-full max-w-[1200px] min-w-0 flex-col gap-5">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
