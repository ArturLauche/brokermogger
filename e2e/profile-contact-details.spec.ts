import { randomUUID } from "node:crypto";
import { devices } from "@playwright/test";
import { maskEmail, maskPhone } from "../lib/security/masking";
import { expect, test } from "./fixtures";
import { fillProfile, resetBrowserAuthenticationLimit, signIn } from "./helpers";

test.use({ ...devices["Pixel 7"] });
test.beforeAll(resetBrowserAuthenticationLimit);

test("finishes a new profile with the optional matching fields empty", async ({
  page,
}) => {
  await signIn(page, `skip-details-${randomUUID()}@example.org`);
  await page.getByRole("link", { name: "Set up your profile", exact: true }).click();
  await fillProfile(page, "alex.replies@example.com", "Alex Browser");
  await page.getByRole("button", { name: "Finish setup", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard/);
});

test("keeps contact details distinct and preserves matching details while correcting them", async ({
  page,
}) => {
  const accountEmail = `sign-in-${randomUUID()}@example.org`;
  const contactEmail = "alex.replies@example.com";
  await signIn(page, accountEmail);
  await page.getByRole("link", { name: "Set up your profile", exact: true }).click();

  const profileEmail = page.getByLabel("Profile contact email (required)");
  await expect(page.getByText("Sign-in email", { exact: true })).toBeVisible();
  await expect(page.getByText(maskEmail(accountEmail), { exact: true })).toBeVisible();
  await expect(profileEmail).toHaveValue("");
  await expect(profileEmail).toHaveAccessibleDescription(
    /can appear in letters to brokers/
  );
  await fillProfile(page, contactEmail, "Alex Browser");

  const emails = page.getByLabel("Additional email addresses (optional)");
  const phones = page.getByLabel("Phone numbers (optional)");
  await expect(emails).toHaveAttribute("inputmode", "email");
  await expect(phones).toHaveAttribute("inputmode", "text");
  await expect(emails).toHaveAttribute("enterkeyhint", "enter");
  await expect(phones).toHaveAttribute("enterkeyhint", "enter");

  await emails.fill("alex.old@example.com");
  await emails.press("End");
  await emails.press("Enter");
  await page.keyboard.insertText("alex.work+tag@example.org");
  await emails.press("Tab");
  await expect(phones).toBeFocused();
  await page.keyboard.insertText("+1 (202) 555-0142");
  await phones.press("Enter");
  await page.keyboard.insertText("020 7946 0958");
  const validEmails = "alex.old@example.com\nalex.work+tag@example.org";
  const validPhones = "+1 (202) 555-0142\n020 7946 0958";
  await expect(emails).toHaveValue(validEmails);
  await expect(phones).toHaveValue(validPhones);

  const finish = page.getByRole("button", { name: "Finish setup", exact: true });
  const invalidEmails = `${validEmails}\nmissing-domain@`;
  const invalidPhones = `${validPhones}\n0800 FICTITIOUS`;
  await emails.fill(invalidEmails);
  await phones.fill(invalidPhones);
  await finish.press("Enter");
  await expect(emails).toHaveAccessibleDescription(/Enter one valid email address/);
  await expect(phones).toHaveAccessibleDescription(/Enter one phone number/);
  await expect(emails).toBeFocused();
  await expect(emails).toHaveValue(invalidEmails);
  await expect(phones).toHaveValue(invalidPhones);
  await expect(profileEmail).toHaveValue(contactEmail);
  await expect(page.getByLabel("Country of residence")).toHaveValue("US");
  await expect(page.getByLabel("State or District of Columbia")).toHaveValue("CA");

  // A second error should preserve the changes made since the first attempt.
  const tooManyEmails = Array.from({ length: 29 }, (_, i) => `alex${i}@example.org`).join(
    "\n"
  );
  await emails.fill(tooManyEmails);
  await phones.fill(validPhones);
  await finish.click();
  await expect(phones).toHaveAccessibleDescription(/Save up to 30 distinct details/);
  await expect(phones).toBeFocused();
  await expect(emails).toHaveValue(tooManyEmails);
  await expect(phones).toHaveValue(validPhones);

  await emails.fill(`${validEmails}\nALEX.OLD@example.com\n`);
  await phones.fill(`${validPhones}\n+12025550142\n`);
  await finish.click();
  await expect(page).toHaveURL(/\/dashboard/);

  await page.goto("/vault");
  const rows = page.getByRole("table").getByRole("row");
  const emailsInVault = rows.filter({
    has: page.getByRole("cell", { name: "Email address", exact: true }),
  });
  const phonesInVault = rows.filter({
    has: page.getByRole("cell", { name: "Phone number", exact: true }),
  });
  await expect(emailsInVault).toHaveCount(3);
  await expect(phonesInVault).toHaveCount(2);
  await expect(emailsInVault.filter({ hasText: maskEmail(contactEmail) })).toHaveCount(1);
  await expect(emailsInVault.filter({ hasText: maskEmail(accountEmail) })).toHaveCount(0);

  await page.getByRole("link", { name: "Edit profile", exact: true }).click();
  const revealEditor = page.getByRole("button", { name: "Reveal to edit" });
  await revealEditor.press("Enter");
  await expect(page.getByText(maskEmail(accountEmail), { exact: true })).toBeVisible();
  await expect(profileEmail).toHaveValue(contactEmail);
  await expect(profileEmail).toHaveAccessibleDescription(
    /can appear in letters to brokers/
  );
  await profileEmail.fill("alex@localhost");
  await page.getByLabel("State or District of Columbia").selectOption("NV");
  await page.getByRole("button", { name: "Save profile", exact: true }).press("Enter");
  await expect(profileEmail).toHaveAccessibleDescription(/Invalid email address/i);
  await expect(profileEmail).toBeFocused();
  await expect(profileEmail).toHaveValue("alex@localhost");
  await expect(page.getByLabel("State or District of Columbia")).toHaveValue("NV");
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(contactEmail);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/vault\?saved=profile/);

  const identifierType = page.getByLabel("Type", { exact: true });
  await identifierType.selectOption("PHONE");
  const phone = page.getByLabel("Phone number (required)");
  const label = page.getByLabel("Label (optional)");
  await expect(phone).toHaveAttribute("inputmode", "tel");
  await expect(phone).toHaveAccessibleDescription(/save each one separately/);
  await phone.fill("+12025550142");
  await label.fill("Previous number");
  const add = page.getByRole("button", { name: "Add identifier", exact: true });
  await add.press("Enter");
  await expect(phone).toHaveAccessibleDescription(/already exists on this profile/);
  await expect(phone).toBeFocused();
  await expect(phone).toHaveValue("+12025550142");
  await expect(label).toHaveValue("Previous number");
  await expect(identifierType).toHaveValue("PHONE");

  const addedPhone = "202.555.0185";
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(addedPhone);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/vault\?saved=identifier/);
  await expect(phonesInVault).toHaveCount(3);

  await phonesInVault
    .filter({ hasText: maskPhone(addedPhone) })
    .getByRole("link", { name: "Edit", exact: true })
    .click();
  await revealEditor.press("Enter");
  await expect(phone).toHaveValue(addedPhone);
  await identifierType.selectOption("EMAIL");
  const identifierEmail = page.getByLabel("Email address (required)", { exact: true });
  await identifierEmail.fill("alex@localhost");
  await page.getByRole("button", { name: "Save identifier", exact: true }).press("Enter");
  await expect(identifierEmail).toHaveAccessibleDescription(
    /Enter one valid email address/
  );
  await expect(identifierEmail).toBeFocused();
  await expect(identifierEmail).toHaveValue("alex@localhost");
  await expect(identifierType).toHaveValue("EMAIL");
  await expect(label).toHaveValue("Previous number");

  const correctedEmail = "alex.updated@example.net";
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(correctedEmail);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/vault\?saved=identifier/);
  await expect(phonesInVault).toHaveCount(2);
  await emailsInVault
    .filter({ hasText: maskEmail(correctedEmail) })
    .getByRole("link", { name: "Edit", exact: true })
    .click();
  await revealEditor.press("Enter");
  await expect(identifierType).toHaveValue("EMAIL");
  await expect(identifierEmail).toHaveValue(correctedEmail);
});
