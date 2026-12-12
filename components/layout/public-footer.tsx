/**
 * Footer of the public pages.
 *
 * Says what the project is, under which licence it ships, where to report a
 * security problem and, plainly, that none of this is legal advice. The links
 * are props because a self hosted instance decides where its source and its
 * documentation live. Defaults point at the public Brokermogger repository
 * until the operator overrides them.
 */
import Link from "next/link";

import { BrandMark } from "@/components/common/brand-mark";
import {
  DEFAULT_DOCUMENTATION_URL,
  DEFAULT_REPOSITORY_URL,
  DEFAULT_SECURITY_ADVISORIES_URL,
  DEFAULT_SECURITY_CONTACT,
  isPlaceholderSecurityContact,
  LICENSE_NAME,
  SITE_NAME,
} from "@/lib/config/site";
import { ExternalLink } from "@/components/common/external-link";
import { cn } from "@/lib/utils";

export const PLACEHOLDER_REPOSITORY_URL = DEFAULT_REPOSITORY_URL;
export const PLACEHOLDER_DOCUMENTATION_URL = DEFAULT_DOCUMENTATION_URL;
export const PLACEHOLDER_SECURITY_CONTACT = DEFAULT_SECURITY_CONTACT;

export interface PublicFooterProps {
  instanceName?: string;
  repositoryUrl?: string;
  documentationUrl?: string;
  securityContactEmail?: string;
  licenseName?: string;
  className?: string;
}

export function PublicFooter({
  instanceName = SITE_NAME,
  repositoryUrl = DEFAULT_REPOSITORY_URL,
  documentationUrl = DEFAULT_DOCUMENTATION_URL,
  securityContactEmail = DEFAULT_SECURITY_CONTACT,
  licenseName = LICENSE_NAME,
  className,
}: PublicFooterProps) {
  const securityIsPlaceholder = isPlaceholderSecurityContact(securityContactEmail);
  return (
    <footer className={cn("border-t border-border bg-card", className)}>
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-8 sm:px-6">
        <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:gap-6 lg:grid-cols-[1.4fr_1.2fr_1fr_0.8fr]">
          <div className="col-span-2 flex min-w-0 flex-col gap-2 lg:col-span-1">
            <p className="inline-flex items-center gap-2 font-heading text-sm font-semibold tracking-[-0.01em] text-foreground">
              <BrandMark className="size-4" />
              {instanceName}
            </p>
            <p className="text-[13.5px] leading-6 text-muted-foreground">
              Free and open source software for preparing, approving and tracking your own
              privacy requests. You can run your own instance.
            </p>
          </div>

          <div className="flex min-w-0 flex-col gap-2 [overflow-wrap:anywhere]">
            <h2 className="text-[13px] font-semibold text-foreground">Project</h2>
            <ul className="flex flex-col gap-2 text-[13.5px] text-muted-foreground">
              <li>
                <ExternalLink href={documentationUrl}>Documentation</ExternalLink>
              </li>
              <li>
                <ExternalLink href={repositoryUrl}>Source code</ExternalLink>
              </li>
              <li>
                Licence:{" "}
                <span className="font-mono text-xs text-foreground">{licenseName}</span>
              </li>
            </ul>
            <p className="text-xs text-muted-foreground">
              The operator of this instance configures the repository and documentation
              links.
            </p>
          </div>

          <div className="flex min-w-0 flex-col gap-2 [overflow-wrap:anywhere]">
            <h2 className="text-[13px] font-semibold text-foreground">Security</h2>
            <ul className="flex flex-col gap-2 text-[13.5px] text-muted-foreground">
              <li>
                Report a vulnerability:{" "}
                {securityIsPlaceholder ? (
                  <ExternalLink href={DEFAULT_SECURITY_ADVISORIES_URL}>
                    GitHub security advisories
                  </ExternalLink>
                ) : (
                  <a
                    href={`mailto:${securityContactEmail}`}
                    className="underline underline-offset-4 transition-colors hover:text-foreground"
                  >
                    {securityContactEmail}
                  </a>
                )}
              </li>
              <li>
                <Link
                  href="/#security"
                  className="underline underline-offset-4 transition-colors hover:text-foreground"
                >
                  Security principles
                </Link>
              </li>
            </ul>
          </div>

          <div className="flex min-w-0 flex-col gap-2 [overflow-wrap:anywhere]">
            <h2 className="text-[13px] font-semibold text-foreground">Account</h2>
            <ul className="flex flex-col gap-2 text-[13.5px] text-muted-foreground">
              <li>
                <Link
                  href="/login"
                  className="underline underline-offset-4 transition-colors hover:text-foreground"
                >
                  Log in
                </Link>
              </li>
              <li>
                <Link
                  href="/login"
                  className="underline underline-offset-4 transition-colors hover:text-foreground"
                >
                  Create an account
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <p className="border-t border-border pt-6 text-xs leading-5 text-muted-foreground">
          {instanceName} is not a law firm and does not give legal advice. The information
          in this interface describes what the software does, not what the law requires in
          your situation.
        </p>
      </div>
    </footer>
  );
}
