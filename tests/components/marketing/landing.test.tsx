import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PublicHeader } from "@/components/layout/public-header";
import { CountryCoverage } from "@/components/marketing/country-coverage";
import { Hero } from "@/components/marketing/hero";
import { HowItWorks } from "@/components/marketing/how-it-works";
import { OpenSourceHosting } from "@/components/marketing/open-source-hosting";
import { SecurityPrinciples } from "@/components/marketing/security-principles";
import { SITE_DESCRIPTION } from "@/lib/config/site";
import { PUBLIC_FAQ_ITEMS } from "@/lib/content/faq";

describe("Landing page components", () => {
  it("renders a plain-English H1, single /login hero CTA, and non-interactive two-pane preview", () => {
    render(<Hero />);

    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading).toHaveTextContent(/data broker/i);

    const loginLinks = screen
      .getAllByRole("link")
      .filter((link) => link.getAttribute("href") === "/login");
    expect(loginLinks).toHaveLength(1);
    expect(loginLinks[0]).toHaveAccessibleName(/sign in with email/i);

    expect(screen.getByRole("link", { name: /see how it works/i })).toHaveAttribute(
      "href",
      "/#how-it-works"
    );

    const preview = screen.getByRole("region", {
      name: /synthetic example of a privacy request awaiting your review/i,
    });
    expect(within(preview).getByText(/Example Broker GmbH/i)).toBeInTheDocument();
    expect(within(preview).getByText(/Draft · Not sent/i)).toBeInTheDocument();
    expect(
      within(preview).getByText(/Subject: Request for erasure/i)
    ).toBeInTheDocument();
    expect(within(preview).queryAllByRole("button")).toHaveLength(0);
    expect(within(preview).queryAllByRole("checkbox")).toHaveLength(0);
    expect(preview.textContent ?? "").not.toMatch(/\bremoved\b/i);

    expect(
      screen.getByText(/track deadlines and log broker replies/i)
    ).toBeInTheDocument();
    expect(
      screen.getByText(/before request details are sent to a broker/i)
    ).toBeInTheDocument();
    expect(document.body.textContent ?? "").not.toMatch(/tracks\s+every reply/i);
    expect(document.body.textContent ?? "").not.toMatch(/before anything is sent/i);
    expect(
      within(preview).getByText(/What happens next: review before sending to a broker/)
    ).toBeInTheDocument();
    expect(preview.textContent ?? "").not.toMatch(
      /nothing leaves without your approval/i
    );
  });

  it("distinguishes supported legal rules from contactable brokers in coverage", () => {
    render(<CountryCoverage />);

    const section = screen.getByRole("region", { name: /where it works/i });
    expect(section).toHaveAttribute("id", "coverage");
    expect(
      within(section).getByRole("heading", {
        level: 3,
        name: /rules and templates supported/i,
      })
    ).toBeInTheDocument();
    expect(
      within(section).getByRole("heading", {
        level: 3,
        name: /brokers you can actually contact/i,
      })
    ).toBeInTheDocument();
    expect(
      within(section).getByRole("heading", { level: 3, name: "Canada" })
    ).toBeInTheDocument();
    expect(section.textContent ?? "").not.toMatch(/guaranteed removal/i);
  });

  it("preserves open-source anchors and operator-configured repository/documentation links", () => {
    const { container } = render(
      <OpenSourceHosting
        repositoryUrl="https://code.operator.example/brokermogger"
        documentationUrl="https://docs.operator.example/brokermogger"
      />
    );

    expect(container.querySelector("#open-source")).not.toBeNull();
    expect(container.querySelector("#self-hosting")).not.toBeNull();
    expect(container.querySelector("#free-access")).not.toBeNull();
    expect(screen.getByRole("link", { name: /inspect source code/i })).toHaveAttribute(
      "href",
      "https://code.operator.example/brokermogger"
    );
    expect(screen.getByRole("link", { name: /read documentation/i })).toHaveAttribute(
      "href",
      "https://docs.operator.example/brokermogger"
    );
  });

  it("supports single-action header on landing while preserving split mode elsewhere", () => {
    const { rerender } = render(<PublicHeader authMode="single" />);
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/login"
    );
    expect(screen.queryByRole("link", { name: "Sign up" })).not.toBeInTheDocument();

    rerender(<PublicHeader />);
    expect(screen.getByRole("link", { name: "Log in" })).toHaveAttribute(
      "href",
      "/login"
    );
    expect(screen.getByRole("link", { name: "Sign up" })).toHaveAttribute(
      "href",
      "/login"
    );
  });

  it("keeps privacy, manual submission, and dual-switch sending claims accurate", () => {
    const { container: securityContainer } = render(<SecurityPrinciples />);
    const securityText = securityContainer.textContent ?? "";
    expect(securityText).toMatch(/configured mail provider/i);
    expect(securityText).toMatch(/both instance sending switches/i);
    expect(securityText).not.toMatch(/stays in the instance/i);
    expect(securityText).not.toMatch(/four-gate/i);

    const { container: workflowContainer } = render(<HowItWorks />);
    const workflowText = workflowContainer.textContent ?? "";
    expect(workflowText).toMatch(/does not prove a broker received/i);
    expect(workflowText).toMatch(/both instance sending switches/i);
    expect(workflowText).toMatch(
      /No request details are sent to a broker until you confirm/i
    );
    expect(workflowText).not.toMatch(/Nothing is sent until you confirm/i);
    expect(workflowText).toMatch(/Submit and log replies/i);
    expect(workflowText).not.toMatch(/Submit and track replies/i);

    expect(SITE_DESCRIPTION).toMatch(
      /no request details to a broker without your approval/i
    );
    expect(SITE_DESCRIPTION).not.toMatch(/sends nothing without your approval/i);

    const deletionFaq = PUBLIC_FAQ_ITEMS.find((item) => item.id === "deletion");
    expect(deletionFaq?.answer).toMatch(/you log any reply/i);
    expect(deletionFaq?.answer).not.toMatch(/sends it after your approval/i);
    expect(deletionFaq?.answer).not.toMatch(/records the answer/i);

    const storageFaq = PUBLIC_FAQ_ITEMS.find((item) => item.id === "storage");
    expect(storageFaq?.answer).toMatch(/configured mail provider/i);
    expect(storageFaq?.answer).not.toMatch(/stays in the instance/i);

    const sendingFaq = PUBLIC_FAQ_ITEMS.find((item) => item.id === "sending");
    expect(sendingFaq?.answer).toMatch(/both instance sending switches/i);
  });
});
