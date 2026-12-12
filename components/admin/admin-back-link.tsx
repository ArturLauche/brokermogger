import { ArrowLeftIcon } from "lucide-react";
import Link from "next/link";

export function AdminBackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      className="inline-flex min-h-9 items-center gap-1.5 hover:underline focus-visible:underline"
    >
      <ArrowLeftIcon aria-hidden="true" className="size-3.5 shrink-0" />
      {label}
    </Link>
  );
}
