import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { LetterPreview } from "@/components/common/letter-preview";

it("keeps English disclosure labels separate from the language of a sealed letter", async () => {
  const user = userEvent.setup();
  const subject = "Demande d’accès";
  const body = "Merci de me répondre par courrier.";
  const { rerender } = render(
    <div lang="en">
      <LetterPreview subject={subject} body={body} locale="fr-FR" />
    </div>
  );
  const reveal = screen.getByText(/Reveal request text/);
  expect(reveal.closest("[lang]")).toHaveAttribute("lang", "en");
  expect(screen.getByText(body)).not.toBeVisible();
  await user.click(reveal);
  expect(screen.getByText(body)).toBeVisible();
  expect(screen.getByText(subject)).toHaveAttribute("lang", "fr-FR");
  expect(screen.getByText(body)).toHaveAttribute("lang", "fr-FR");
  expect(screen.getByText("Subject:").closest("[lang]")).toHaveAttribute("lang", "en");
  rerender(
    <LetterPreview
      subject="Content erased"
      body="The content was erased."
      locale={undefined}
    />
  );
  expect(screen.getByText("The content was erased.")).not.toHaveAttribute("lang");
});
